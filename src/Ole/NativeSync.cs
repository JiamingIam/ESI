// ESI (Editor Supporting Information) - object storage <-> editable sub-file synchronisation, EMF rendering and hashing.
// From the verification lab (rounds 3-4). C# 5.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;
using ComTypes = System.Runtime.InteropServices.ComTypes;

namespace ResearchWorkspace
{
    public static class NativeSync
    {
        // Round 4 experiment: release hidden render copies completely (Mnova kept them as hidden documents).
        public static bool FullRelease = false;

        public static void ReleaseRenderObject(object o)
        {
            if (o == null) return;
            if (FullRelease)
            {
                try { ((IOleObject)o).SetClientSite(null); } catch { }
                try { Marshal.FinalReleaseComObject(o); } catch { }
                GC.Collect(); GC.WaitForPendingFinalizers();
                try { Native.CoFreeUnusedLibraries(); } catch { }
            }
            else { try { Marshal.ReleaseComObject(o); } catch { } }
        }

        public static string StreamFor(string kind) { return kind == "ChemDraw" ? "CONTENTS" : "MNOVA-CONTENTS"; }
        public static string ExtFor(string kind) { return kind == "ChemDraw" ? ".cdx" : ".mnova"; }

        static string Hx(int hr) { return "0x" + hr.ToString("X8"); }

        public static string Sha1(byte[] data)
        {
            using (SHA1 sha = SHA1.Create()) return BitConverter.ToString(sha.ComputeHash(data)).Replace("-", "").ToLowerInvariant();
        }

        public static string Short(string sha1) { return string.IsNullOrEmpty(sha1) ? "(none)" : sha1.Substring(0, Math.Min(12, sha1.Length)); }

        // Read a file that another program (Mnova, ChemDraw, an editor) may still have open.
        public static byte[] ReadFileShared(string path)
        {
            for (int attempt = 0; ; attempt++)
            {
                try { return ReadFileSharedOnce(path); }
                catch (IOException) { if (attempt >= 10) throw; Thread.Sleep(300); }
            }
        }

        internal static byte[] ReadFileSharedOnce(string path, FileShare sharing = FileShare.ReadWrite | FileShare.Delete)
        {
            using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, sharing))
            {
                byte[] buf = new byte[fs.Length];
                int offset = 0;
                while (offset < buf.Length)
                {
                    int read = fs.Read(buf, offset, buf.Length - offset);
                    if (read <= 0) break;
                    offset += read;
                }
                return buf;
            }
        }

        internal const int FileWriteRetries = 10;
        // Overwrite a file in place (keeps the file's identity, so viewers watching it see a plain "changed" event).
        public static void WriteFileInPlace(string path, byte[] data, int retries = FileWriteRetries)
        {
            string tmp = path + ".rwtmp";
            File.WriteAllBytes(tmp, data);
            for (int attempt = 0; ; attempt++)
            {
                try { File.Copy(tmp, path, true); break; }
                catch (IOException) { if (attempt >= retries) throw; Thread.Sleep(300); }
            }
            try { File.Delete(tmp); } catch { }
        }

        public static byte[] ReadStream(IStorage stg, string name)
        {
            ComTypes.IStream s;
            int hr = stg.OpenStream(name, IntPtr.Zero, Native.STGM_READ | Native.STGM_SHARE_EXCLUSIVE, 0, out s);
            if (hr != 0 || s == null) return null;
            try
            {
                ComTypes.STATSTG st;
                s.Stat(out st, 1);
                long size = st.cbSize;
                byte[] buf = new byte[size];
                int offset = 0;
                while (offset < size)
                {
                    int chunk = (int)Math.Min(1 << 20, size - offset);
                    byte[] tmp = new byte[chunk];
                    IntPtr pRead = Marshal.AllocCoTaskMem(4);
                    try
                    {
                        s.Read(tmp, chunk, pRead);
                        int n = Marshal.ReadInt32(pRead);
                        if (n <= 0) break;
                        Buffer.BlockCopy(tmp, 0, buf, offset, n);
                        offset += n;
                    }
                    finally { Marshal.FreeCoTaskMem(pRead); }
                }
                return buf;
            }
            finally { Marshal.ReleaseComObject(s); }
        }

        public static int WriteStream(IStorage stg, string name, byte[] data)
        {
            stg.DestroyElement(name);
            ComTypes.IStream s;
            int hr = stg.CreateStream(name, Native.STGM_CREATE | Native.STGM_READWRITE | Native.STGM_SHARE_EXCLUSIVE, 0, 0, out s);
            if (hr != 0 || s == null) return hr == 0 ? Native.E_FAIL : hr;
            try
            {
                int off = 0;
                while (off < data.Length)
                {
                    int chunk = Math.Min(1 << 20, data.Length - off);
                    byte[] tmp = new byte[chunk];
                    Buffer.BlockCopy(data, off, tmp, 0, chunk);
                    s.Write(tmp, chunk, IntPtr.Zero);
                    off += chunk;
                }
                s.Commit(0);
            }
            finally { Marshal.ReleaseComObject(s); }
            return 0;
        }

        public static int RemoveCachedPictures(IStorage stg)
        {
            int removed = 0;
            for (int k = 0; k < 8; k++) if (stg.DestroyElement("\u0002OlePres00" + k) == 0) removed++;
            return removed;
        }

        static ComTypes.FORMATETC EmfFormat()
        {
            ComTypes.FORMATETC fe = new ComTypes.FORMATETC();
            fe.cfFormat = Native.CF_ENHMETAFILE; fe.dwAspect = ComTypes.DVASPECT.DVASPECT_CONTENT; fe.lindex = -1; fe.tymed = ComTypes.TYMED.TYMED_ENHMF;
            return fe;
        }

        public static byte[] EmfFrom(ComTypes.IDataObject d, Action<string> log)
        {
            if (d == null) return null;
            ComTypes.FORMATETC fe = EmfFormat();
            ComTypes.STGMEDIUM med;
            try { d.GetData(ref fe, out med); }
            catch (Exception ex) { log("GetData(EMF) failed: " + ex.Message); return null; }
            try
            {
                if (med.unionmember == IntPtr.Zero) return null;
                uint n = Native.GetEnhMetaFileBits(med.unionmember, 0, null);
                if (n == 0) return null;
                byte[] emf = new byte[n];
                Native.GetEnhMetaFileBits(med.unionmember, n, emf);
                return emf;
            }
            finally { Native.ReleaseStgMedium(ref med); }
        }

        // Put a picture into the object's own picture cache (what Word and other containers show before activation).
        public static int SetCachedPicture(object oleObject, byte[] emf, Action<string> log)
        {
            IOleCache cache = oleObject as IOleCache;
            if (cache == null) { log("cache: IOleCache not available"); return Native.E_NOINTERFACE; }
            ComTypes.FORMATETC fe = EmfFormat();
            int conn;
            int hrC = cache.Cache(ref fe, 0, out conn);
            IntPtr hemf = Native.SetEnhMetaFileBits((uint)emf.Length, emf);
            if (hemf == IntPtr.Zero) { log("cache: SetEnhMetaFileBits failed"); return Native.E_FAIL; }
            ComTypes.STGMEDIUM med = new ComTypes.STGMEDIUM();
            med.tymed = ComTypes.TYMED.TYMED_ENHMF; med.unionmember = hemf; med.pUnkForRelease = null;
            int hrS;
            try { hrS = cache.SetData(ref fe, ref med, false); }
            finally { Native.DeleteEnhMetaFile(hemf); }
            log("cache: Cache=" + Hx(hrC) + " SetData=" + Hx(hrS) + " (" + emf.Length + " bytes EMF)");
            return hrS;
        }

        // Render the object stored in olePath with its professional app, ignoring the cached picture.
        public static byte[] RenderStorageFile(string olePath, Action<string> log)
        {
            Stopwatch sw = Stopwatch.StartNew();
            IStorage src = null, dst = null; object o = null;
            string tmp = Path.Combine(Path.GetTempPath(), "rw_render_" + Guid.NewGuid().ToString("N") + ".ole");
            try
            {
                int hr = Native.StgOpenStorage(olePath, null, Native.STGM_READ | Native.STGM_SHARE_DENY_WRITE, IntPtr.Zero, 0, out src);
                if (hr != 0 || src == null) { log("render: cannot open " + olePath + " " + Hx(hr)); return null; }
                hr = Native.StgCreateDocfile(tmp, Native.STGM_CREATE | Native.STGM_READWRITE | Native.STGM_SHARE_EXCLUSIVE, 0, out dst);
                if (hr != 0) { log("render: StgCreateDocfile " + Hx(hr)); return null; }
                src.CopyTo(0, IntPtr.Zero, IntPtr.Zero, dst);
                Marshal.ReleaseComObject(src); src = null;
                RemoveCachedPictures(dst);
                dst.Commit(0);
                long tCopy = sw.ElapsedMilliseconds;
                Guid iid = Native.IID_IOleObject;
                hr = Native.OleLoad(dst, ref iid, new QuietSite(), out o);
                if (hr != 0 || o == null) { log("render: OleLoad " + Hx(hr)); return null; }
                long tLoad = sw.ElapsedMilliseconds;
                int hrRun = Native.OleRun(o);
                long tRun = sw.ElapsedMilliseconds;
                byte[] emf = EmfFrom(o as ComTypes.IDataObject, log);
                long tGet = sw.ElapsedMilliseconds;
                ((IOleObject)o).Close(Native.OLECLOSE_NOSAVE);
                log("render: OleRun=" + Hx(hrRun) + " copy " + tCopy + " ms, load " + (tLoad - tCopy) + " ms, run " + (tRun - tLoad) + " ms, render " + (tGet - tRun) + " ms, total " + sw.ElapsedMilliseconds + " ms, emf " + (emf == null ? 0 : emf.Length) + " bytes");
                return emf;
            }
            catch (Exception ex) { log("render error: " + ex.Message); return null; }
            finally
            {
                if (o != null) ReleaseRenderObject(o);
                if (src != null) { try { Marshal.ReleaseComObject(src); } catch { } }
                if (dst != null) { try { Marshal.ReleaseComObject(dst); } catch { } }
                try { File.Delete(tmp); } catch { }
            }
        }

        // Replace the editable content of the object stored in olePath with 'native' (for example a sub-file saved by
        // Mnova or ChemDraw outside ESI), let the professional app load and re-save it, refresh the
        // object's cached picture and return a fresh EMF preview. The original storage is only replaced on success.
        // hostName: the name the app gives the document it opens for this (Mnova keeps that document, hidden, until Mnova
        // quits; it cannot be closed by script without hitting the user's active document, see rw_mnova.qs).
        public static byte[] RebuildFromNative(string olePath, byte[] native, string kind, bool keepBackup, Action<string> log, string hostName = null)
        {
            Stopwatch sw = Stopwatch.StartNew();
            string tmp = olePath + ".rebuild.tmp";
            IStorage src = null, dst = null; object o = null;
            byte[] emf = null;
            bool ok = false;
            try
            {
                int hr = Native.StgOpenStorage(olePath, null, Native.STGM_READ | Native.STGM_SHARE_DENY_WRITE, IntPtr.Zero, 0, out src);
                if (hr != 0 || src == null) { log("rebuild: cannot open " + olePath + " " + Hx(hr)); return null; }
                hr = Native.StgCreateDocfile(tmp, Native.STGM_CREATE | Native.STGM_READWRITE | Native.STGM_SHARE_EXCLUSIVE, 0, out dst);
                if (hr != 0) { log("rebuild: StgCreateDocfile " + Hx(hr)); return null; }
                src.CopyTo(0, IntPtr.Zero, IntPtr.Zero, dst);
                Marshal.ReleaseComObject(src); src = null;
                int hrW = WriteStream(dst, StreamFor(kind), native);
                int removed = RemoveCachedPictures(dst);
                dst.Commit(0);
                long tPrep = sw.ElapsedMilliseconds;
                Guid iid = Native.IID_IOleObject;
                hr = Native.OleLoad(dst, ref iid, new QuietSite(), out o);
                if (hr != 0 || o == null) { log("rebuild: OleLoad " + Hx(hr)); return null; }
                if (hostName != null) { try { ((IOleObject)o).SetHostNames(HostApp, hostName); } catch { } }
                int hrRun = Native.OleRun(o);
                if (hostName != null) { try { ((IOleObject)o).SetHostNames(HostApp, hostName); } catch { } }
                long tRun = sw.ElapsedMilliseconds;
                emf = EmfFrom(o as ComTypes.IDataObject, log);
                long tGet = sw.ElapsedMilliseconds;
                if (emf != null) SetCachedPicture(o, emf, log);
                IPersistStorage ps = (IPersistStorage)o;
                int hrSave = Native.OleSave(ps, dst, true);
                ps.SaveCompleted(null);
                dst.Commit(0);
                ((IOleObject)o).Close(Native.OLECLOSE_NOSAVE);
                ReleaseRenderObject(o); o = null;
                byte[] after = ReadStream(dst, StreamFor(kind));
                byte[] pres = ReadStream(dst, "\u0002OlePres000");
                Marshal.ReleaseComObject(dst); dst = null;
                log("rebuild (" + kind + "): wrote " + native.Length + " bytes into " + StreamFor(kind) + " (hr " + Hx(hrW) + "), removed " + removed + " old picture(s); app OleRun=" + Hx(hrRun) +
                    " save=" + Hx(hrSave) + "; after save " + StreamFor(kind) + " " + (after == null ? 0 : after.Length) + " bytes, cached picture " + (pres == null ? 0 : pres.Length) + " bytes; " +
                    "prepare " + tPrep + " ms, load+run " + (tRun - tPrep) + " ms, render " + (tGet - tRun) + " ms, total " + sw.ElapsedMilliseconds + " ms");
                if (emf == null || hrSave != 0 || after == null) { log("rebuild: not applied (render or save failed); original kept"); return null; }
                if (keepBackup) File.Copy(olePath, olePath + ".bak", true);
                File.Copy(tmp, olePath, true);
                ok = true;
                return emf;
            }
            catch (Exception ex) { log("rebuild error: " + ex.Message); return null; }
            finally
            {
                if (o != null) ReleaseRenderObject(o);
                if (src != null) { try { Marshal.ReleaseComObject(src); } catch { } }
                if (dst != null) { try { Marshal.ReleaseComObject(dst); } catch { } }
                try { File.Delete(tmp); } catch { }
                if (!ok && emf != null) log("rebuild: storage left unchanged");
            }
        }

        // ---------- new Mnova objects from a .mnova file (M2: NMR data dropped on the document) ----------
        // The streams an object copied from Mnova 15 carries besides its content, as Mnova writes them: CompObj (user
        // type "MestReNova Document", clipboard format "application/mnova", ProgID "MestReNova.Document.1") and the
        // standard Ole stream of an embedded object. Class information only, no user data.
        static readonly byte[] MnovaCompObj = {
            0x01, 0x00, 0xFE, 0xFF, 0x03, 0x0A, 0x00, 0x00, 0xFF, 0xFF, 0xFF, 0xFF, 0x19, 0x90, 0x27, 0x24, 0x29, 0x49, 0x35, 0x4F,
            0xA6, 0x63, 0x68, 0xEB, 0x78, 0xA1, 0xD1, 0x39, 0x14, 0x00, 0x00, 0x00, 0x4D, 0x65, 0x73, 0x74, 0x52, 0x65, 0x4E, 0x6F,
            0x76, 0x61, 0x20, 0x44, 0x6F, 0x63, 0x75, 0x6D, 0x65, 0x6E, 0x74, 0x00, 0x12, 0x00, 0x00, 0x00, 0x61, 0x70, 0x70, 0x6C,
            0x69, 0x63, 0x61, 0x74, 0x69, 0x6F, 0x6E, 0x2F, 0x6D, 0x6E, 0x6F, 0x76, 0x61, 0x00, 0x16, 0x00, 0x00, 0x00, 0x4D, 0x65,
            0x73, 0x74, 0x52, 0x65, 0x4E, 0x6F, 0x76, 0x61, 0x2E, 0x44, 0x6F, 0x63, 0x75, 0x6D, 0x65, 0x6E, 0x74, 0x2E, 0x31, 0x00,
            0xF4, 0x39, 0xB2, 0x71, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00 };
        static readonly byte[] EmbeddedOleStream = { 0x01, 0x00, 0x00, 0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 };

        // MNOVA-HEADER: four big-endian numbers, the picture's width and height in pixels and the screen dpi twice
        // (Mnova 15 copies: 1540 x 1329 and 1500 x 1328 at 168 dpi). Mnova writes its own when it saves the object.
        static byte[] MnovaHeader(int w, int h, int dpi)
        {
            byte[] b = new byte[16];
            int[] v = { w, h, dpi, dpi };
            for (int i = 0; i < 4; i++) { b[i * 4] = (byte)(v[i] >> 24); b[i * 4 + 1] = (byte)(v[i] >> 16); b[i * 4 + 2] = (byte)(v[i] >> 8); b[i * 4 + 3] = (byte)v[i]; }
            return b;
        }

        public static string DescribeMnovaHeader(byte[] h)
        {
            if (h == null || h.Length < 16) return "(none)";
            Func<int, int> at = delegate(int i) { return (h[i] << 24) | (h[i + 1] << 16) | (h[i + 2] << 8) | h[i + 3]; };
            return at(0) + " x " + at(4) + " px at " + at(8) + " dpi";
        }

        // the container name Mnova / ChemDraw show in a figure document's title ("ESI - Figure 3 (1a2b3c4d)")
        public const string HostApp = Program.ShortName;

        // Writes a new object storage holding 'native' (a .mnova file), lets Mnova load it, draw it and save it
        // itself (RebuildFromNative), and returns the picture. olePath is only left behind when Mnova succeeded.
        public static byte[] CreateMnovaObject(string olePath, byte[] native, Action<string> log, string hostName = null)
        {
            IStorage stg;
            int hr = Native.StgCreateDocfile(olePath, Native.STGM_CREATE | Native.STGM_READWRITE | Native.STGM_SHARE_EXCLUSIVE, 0, out stg);
            if (hr != 0 || stg == null) { log("new object: StgCreateDocfile " + Hx(hr)); return null; }
            try
            {
                Guid clsid = Native.CLSID_Mnova;
                stg.SetClass(ref clsid);
                WriteStream(stg, "\u0001CompObj", MnovaCompObj);
                WriteStream(stg, "\u0001Ole", EmbeddedOleStream);
                int dpi = (int)Native.GetDpiForSystem();
                WriteStream(stg, "MNOVA-HEADER", MnovaHeader(1540 * dpi / 168, 1329 * dpi / 168, dpi));
                WriteStream(stg, "MNOVA-CONTENTS", native);
                stg.Commit(0);
            }
            catch (Exception ex) { log("new object: writing the storage failed: " + ex.Message); Marshal.ReleaseComObject(stg); stg = null; TryDelete(olePath); return null; }
            finally { if (stg != null) Marshal.ReleaseComObject(stg); }
            byte[] emf = RebuildFromNative(olePath, native, "Mnova", false, log, hostName);
            if (emf == null) { TryDelete(olePath); return null; }
            log("new object: Mnova saved it with MNOVA-HEADER " + DescribeMnovaHeader(ReadStreamOfFile(olePath, "MNOVA-HEADER")) + "; picture " + EmfSize(emf));
            return emf;
        }

        static void TryDelete(string path) { try { if (File.Exists(path)) File.Delete(path); } catch { } }

        public static byte[] EditableContent(byte[] ole, string kind)
        {
            return DrawingAdapter.UsesStorage(kind) ? ole : ReadStreamOfBytes(ole, StreamFor(kind));
        }

        public static byte[] ReadStreamOfBytes(byte[] ole, string stream)
        {
            string tmp = null;
            try
            {
                string dir = Path.Combine(Path.GetTempPath(), "ESI", "storage");
                Directory.CreateDirectory(dir);
                tmp = Path.Combine(dir, Guid.NewGuid().ToString("N") + ".ole");
                File.WriteAllBytes(tmp, ole);
                return ReadStreamOfFile(tmp, stream);
            }
            catch (Exception ex) { Log.Write("object data: " + ex.Message); return null; }
            finally { if (tmp != null) try { File.Delete(tmp); } catch { } }
        }

        public static byte[] ReadStreamOfFile(string olePath, string stream)
        {
            IStorage stg;
            int hr = Native.StgOpenStorage(olePath, null, Native.STGM_READ | Native.STGM_SHARE_DENY_WRITE, IntPtr.Zero, 0, out stg);
            if (hr != 0 || stg == null) return null;
            try { return ReadStream(stg, stream); }
            finally { Marshal.ReleaseComObject(stg); }
        }

        // "W x H px (w x h mm)" from an EMF header, for the log.
        public static string EmfSize(byte[] emf)
        {
            if (emf == null || emf.Length < 40) return "(none)";
            int l = BitConverter.ToInt32(emf, 8), t = BitConverter.ToInt32(emf, 12), r = BitConverter.ToInt32(emf, 16), b = BitConverter.ToInt32(emf, 20);
            int fl = BitConverter.ToInt32(emf, 24), ft = BitConverter.ToInt32(emf, 28), fr = BitConverter.ToInt32(emf, 32), fb = BitConverter.ToInt32(emf, 36);
            return (r - l) + " x " + (b - t) + " px (" + ((fr - fl) / 100) + " x " + ((fb - ft) / 100) + " mm), " + emf.Length + " bytes";
        }

        // Writes preview.emf (vector, for PDF/Word export) and preview.png (for Markdown editors) next to the object.
        // Returns the sha1 of the PNG.
        // Round 4: Mnova hands out a picture whose bytes differ on every call even when nothing changed: a few
        // uninitialized bytes inside EMR_GDICOMMENT and EMR_CREATEDIBPATTERNBRUSHPT records and in the padding
        // after odd-length strings in EMR_EXTTEXTOUTW. For change detection, hash every record in full except
        // those bytes (for the first two record types only type and size count).
        public static string EmfContentHash(byte[] emf)
        {
            using (SHA1 sha = SHA1.Create())
            {
                int off = 0;
                while (off + 8 <= emf.Length)
                {
                    uint type = BitConverter.ToUInt32(emf, off);
                    uint size = BitConverter.ToUInt32(emf, off + 4);
                    if (size < 8 || off + (long)size > emf.Length) { sha.TransformBlock(emf, off, emf.Length - off, null, 0); off = emf.Length; break; }
                    if (type == 84 && size >= 76)
                    {
                        // EMR_EXTTEXTOUTW: the padding after an odd-length string holds uninitialized bytes
                        byte[] rec = new byte[size];
                        Buffer.BlockCopy(emf, off, rec, 0, (int)size);
                        int nChars = BitConverter.ToInt32(rec, 44), offString = BitConverter.ToInt32(rec, 48), offDx = BitConverter.ToInt32(rec, 72);
                        int strEnd = offString + 2 * nChars;
                        if (nChars >= 0 && strEnd >= 0 && offDx > strEnd && offDx <= rec.Length)
                            for (int k = strEnd; k < offDx; k++) rec[k] = 0;
                        sha.TransformBlock(rec, 0, rec.Length, null, 0);
                    }
                    else sha.TransformBlock(emf, off, (type == 70 || type == 94) ? 8 : (int)size, null, 0);
                    off += (int)size;
                }
                sha.TransformFinalBlock(new byte[0], 0, 0);
                return BitConverter.ToString(sha.Hash).Replace("-", "").ToLowerInvariant();
            }
        }

        public static string WritePreview(string dir, byte[] emf, int width, int retries = FileWriteRetries)
        {
            byte[] png;
            using (Bitmap bmp = RenderEmf(emf, width))
            {
                if (bmp == null) throw new IOException("The figure's EMF preview could not be drawn.");
                using (MemoryStream ms = new MemoryStream()) { bmp.Save(ms, ImageFormat.Png); png = ms.ToArray(); }
            }
            WriteFileInPlace(Path.Combine(dir, "preview.png"), png, retries);
            WriteFileInPlace(Path.Combine(dir, "preview.emf"), emf, retries);
            return Sha1(png);
        }

        public static Bitmap RenderEmf(byte[] emf, int width)
        {
            try
            {
                using (MemoryStream ms = new MemoryStream(emf))
                using (Metafile mf = new Metafile(ms))
                {
                    MetafileHeader hd = mf.GetMetafileHeader();
                    int w = width;
                    int h = Math.Max(1, (int)((double)width * hd.Bounds.Height / Math.Max(1, hd.Bounds.Width)));
                    Bitmap bmp = new Bitmap(w, h);
                    using (Graphics g = Graphics.FromImage(bmp))
                    {
                        g.Clear(Color.White);
                        g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.HighQuality;
                        g.DrawImage(mf, new Rectangle(0, 0, w, h));
                    }
                    return bmp;
                }
            }
            catch { return null; }
        }
    }
}
