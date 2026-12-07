// ESI (Editor Supporting Information) - one embedded figure object (one paste = one independent object stored in its own folder).
// Adapted from the verification lab's OleItem (rounds 1-6): no in-place editing (neither Mnova nor ChemDraw
// supports it), files are written into the object's project folder. C# 5.
using System;
using System.IO;
using System.Runtime.InteropServices;
using ComTypes = System.Runtime.InteropServices.ComTypes;

namespace ResearchWorkspace
{
    // What an object needs from the main window.
    public interface IObjectHost
    {
        string ContainerName { get; }
        IntPtr HostWindow { get; }
        RECT HostRect();
        void RunOnUi(Action a);
        void OnServerWindowShown(OleObject o);
        void OnServerClosed(OleObject o);
        void OnPreviewChanged(OleObject o);
    }

    [ComVisible(true)]
    public class OleObject : IOleClientSite, ComTypes.IAdviseSink
    {
        public readonly ObjectInfo Info;
        public string Kind = "unknown";
        public IStorage Storage;
        public IOleObject Obj;
        public bool ServerWindowShown, ClosedByServer;
        public string LastPreviewHash = "", LastNativeHash = "";
        public byte[] LastPreviewEmf;
        public DateTime LastPreviewChange = DateTime.MinValue, LastDataSave = DateTime.MinValue, LastSaveAttempt = DateTime.MinValue;
        readonly IObjectHost host;
        int adviseCookie, dataCookie;
        bool refreshQueued, selfCacheWrite, previewPending;
        System.Windows.Forms.Timer mergeTimer;
        string mergeReason = "";

        public OleObject(IObjectHost h, ObjectInfo info) { host = h; Info = info; LastNativeHash = info.NativeSha1 ?? ""; }

        // Mnova names the document "<container> - <object>"; the id keeps it unique even if two figures share a caption.
        public string AppDocumentName { get; private set; }
        public bool IsRunning { get { return Obj != null && Native.OleIsRunning(Obj); } }

        void Log(string s) { ResearchWorkspace.Log.Write("[" + Info.Caption + " " + Kind + "] " + s); }
        static string Hx(int hr) { return "0x" + hr.ToString("X8"); }

        // ---------- creation and loading ----------
        public bool CreateFromData(ComTypes.IDataObject data)
        {
            int hr = Native.StgCreateDocfile(Info.OlePath, Native.STGM_CREATE | Native.STGM_READWRITE | Native.STGM_SHARE_EXCLUSIVE, 0, out Storage);
            if (hr != 0) { Log("StgCreateDocfile failed " + Hx(hr)); return false; }
            Guid iid = Native.IID_IOleObject;
            object o;
            hr = Native.OleCreateFromData(data, ref iid, Native.OLERENDER_DRAW, IntPtr.Zero, this, Storage, out o);
            Log("OleCreateFromData hr=" + Hx(hr));
            if (hr != 0 || o == null) return false;
            Attach(o);
            if (SaveNow("after-create", false)) return true;
            Release();
            return false;
        }

        // A new embedded object from a file (the program that owns the file type reads it; D22: dropped ChemDraw files).
        // The caller checks Kind: a file type without its own embedding support comes back as a "Package" object.
        public bool CreateFromFile(string path)
        {
            int hr = Native.StgCreateDocfile(Info.OlePath, Native.STGM_CREATE | Native.STGM_READWRITE | Native.STGM_SHARE_EXCLUSIVE, 0, out Storage);
            if (hr != 0) { Log("StgCreateDocfile failed " + Hx(hr)); return false; }
            Guid none = Guid.Empty, iid = Native.IID_IOleObject;
            object o;
            hr = Native.OleCreateFromFile(ref none, path, ref iid, Native.OLERENDER_DRAW, IntPtr.Zero, this, Storage, out o);
            Log("OleCreateFromFile hr=" + Hx(hr) + " (" + Path.GetFileName(path) + ")");
            if (hr != 0 || o == null) return false;
            Attach(o);
            if (AppAdapter.ForKind(Kind) == null || SaveNow("after-create", false)) return true;
            Release();
            return false;
        }

        public bool Load()
        {
            try
            {
                int hr = Native.StgOpenStorage(Info.OlePath, null, Native.STGM_READWRITE | Native.STGM_SHARE_EXCLUSIVE, IntPtr.Zero, 0, out Storage);
                if (hr != 0) { Log("StgOpenStorage failed " + Hx(hr)); Storage = null; return false; }
                if (DrawingAdapter.UsesStorage(Info.Kind))
                {
                    ComTypes.STATSTG stat;
                    if (Storage.Stat(out stat, 1) < 0 || DrawingAdapter.KindForClass(stat.clsid) != Info.Kind)
                    { Release(); return false; }
                }
                Guid iid = Native.IID_IOleObject;
                object o;
                hr = Native.OleLoad(Storage, ref iid, this, out o);
                Log("OleLoad hr=" + Hx(hr));
                if (hr != 0 || o == null) { Release(); return false; }
                Attach(o);
                RestorePreviewHash();
                return true;
            }
            catch (Exception ex) { Log("load error: " + ex.Message); Release(); return false; }
        }

        void Attach(object o)
        {
            Obj = (IOleObject)o;
            Native.OleSetContainedObject(o, true);
            string container = host.ContainerName, name = Info.Caption + " (" + Info.ShortId + ")";
            Obj.SetHostNames(container, name);
            AppDocumentName = container + " - " + name;
            Guid clsid;
            if (Obj.GetUserClassID(out clsid) == 0)
            {
                AppAdapter a = AppAdapter.ForClsid(clsid);
                Kind = a != null ? a.Kind : clsid.ToString();
                if (a is DrawingAdapter) Info.DrawingProgId = DrawingAdapter.ProgramId(clsid);
            }
            int hr = Obj.Advise(this, out adviseCookie);
            IViewObject vo = o as IViewObject;
            if (vo != null) vo.SetAdvise(Native.DVASPECT_CONTENT, 0, this);
            ComTypes.IDataObject dobj = o as ComTypes.IDataObject;
            if (dobj != null)
            {
                try
                {
                    ComTypes.FORMATETC fe = EmfFormat();
                    dobj.DAdvise(ref fe, ComTypes.ADVF.ADVF_NODATA, this, out dataCookie);
                }
                catch (Exception ex) { Log("DAdvise: " + ex.Message); }
            }
            Log("attached (Advise " + Hx(hr) + ")");
        }

        static ComTypes.FORMATETC EmfFormat()
        {
            ComTypes.FORMATETC fe = new ComTypes.FORMATETC();
            fe.cfFormat = Native.CF_ENHMETAFILE; fe.dwAspect = ComTypes.DVASPECT.DVASPECT_CONTENT; fe.lindex = -1; fe.tymed = ComTypes.TYMED.TYMED_ENHMF;
            return fe;
        }

        public int DoVerb(int verb)
        {
            if (Obj == null) return Native.E_FAIL;
            RECT r = host.HostRect();
            int hr = Obj.DoVerb(verb, IntPtr.Zero, this, 0, host.HostWindow, ref r);
            Log("DoVerb(" + verb + ") hr=" + Hx(hr) + " running=" + IsRunning);
            return hr;
        }

        // Releases everything without asking the app to close (used after the app has closed or the object was never run).
        public void Release()
        {
            try
            {
                if (Obj != null)
                {
                    try { Obj.Unadvise(adviseCookie); } catch { }
                    try { Obj.SetClientSite(null); } catch { }
                    try { Marshal.ReleaseComObject(Obj); } catch { }
                }
            }
            finally
            {
                Obj = null;
                if (Storage != null) { try { Marshal.ReleaseComObject(Storage); } catch { } Storage = null; }
                if (mergeTimer != null) { mergeTimer.Stop(); mergeTimer.Dispose(); mergeTimer = null; }
            }
        }

        // ---------- persistence ----------
        // Pulls the current state from the app into object.ole (works while the app is editing it, without the
        // app's own save) and refreshes the editable sub-file next to it.
        public bool SaveNow(string reason, bool quiet)
        {
            if (Obj == null || Storage == null) return false;
            LastSaveAttempt = DateTime.Now;
            try
            {
                IPersistStorage ps = Obj as IPersistStorage;
                if (ps == null) throw new InvalidOperationException("The object does not support persistence.");
                CheckResult(Native.OleSave(ps, Storage, true), "OleSave");
                CheckResult(ps.SaveCompleted(null), "SaveCompleted");
                CheckResult(Storage.Commit(0), "Commit");
                ExtractNative(reason);
                LastDataSave = DateTime.Now;
                if (!quiet) Log("saved (" + reason + ")");
                return true;
            }
            catch (Exception ex) { Log("save error (" + reason + "): " + ex.Message); return false; }
        }

        internal static void CheckResult(int result, string operation)
        {
            if (result < 0) throw new COMException(operation + " failed (" + Hx(result) + ").", result);
        }

        public void SaveBeforeClose()
        {
            if (!RetryPendingPreview(NativeSync.FileWriteRetries))
                throw new IOException(Strings.F("status_figure_save_failed", Info.Caption));
            if (LastPreviewEmf != null) WriteCachedPicture(LastPreviewEmf);
            if (!SaveNow("before close", false)) throw new IOException(Strings.F("status_figure_save_failed", Info.Caption));
        }

        // The editable file straight from the storage as it is (an object that came from Word: nothing is saved first).
        void ExtractNative(string reason)
        {
            byte[] data;
            if (DrawingAdapter.UsesStorage(Kind))
            {
                string snapshot = Path.Combine(Info.Dir, Guid.NewGuid().ToString("N") + ".tmp");
                try
                {
                    if (!CopyStorageTo(snapshot)) throw new IOException("Could not save embedded drawing.");
                    data = File.ReadAllBytes(snapshot);
                }
                finally { if (File.Exists(snapshot)) File.Delete(snapshot); }
            }
            else
            {
                string stream = NativeSync.StreamFor(Kind);
                data = NativeSync.ReadStream(Storage, stream);
                if (data == null) throw new IOException("No " + stream + " stream was saved.");
            }
            string h = NativeSync.Sha1(data);
            if (h == LastNativeHash && File.Exists(Info.NativePath)) return;
            if (string.IsNullOrEmpty(Info.NativeName)) Info.NativeName = ObjectInfo.SafeName(Info.Caption) + ObjectInfo.ExtFor(Kind);
            Directory.CreateDirectory(Path.GetDirectoryName(Info.NativePath));
            NativeSync.WriteFileInPlace(Info.NativePath, data);
            string previous = Info.NativeSha1;
            try
            {
                Info.NativeSha1 = h; Info.Touch("ESI"); Info.Save();
            }
            catch { Info.NativeSha1 = previous; throw; }
            LastNativeHash = h;
            Log("editable file " + Info.NativeName + " updated (" + data.Length + " bytes, " + reason + ")");
        }

        // Copy of the current storage (for an independent duplicate while this object is open).
        public bool CopyStorageTo(string path)
        {
            if (Storage == null) return false;
            IStorage dst;
            int hr = Native.StgCreateDocfile(path, Native.STGM_CREATE | Native.STGM_READWRITE | Native.STGM_SHARE_EXCLUSIVE, 0, out dst);
            if (hr != 0) { Log("copy: StgCreateDocfile " + Hx(hr)); return false; }
            try
            {
                CheckResult(Storage.CopyTo(0, IntPtr.Zero, IntPtr.Zero, dst), "CopyTo");
                ComTypes.STATSTG stat;
                CheckResult(Storage.Stat(out stat, 1), "Storage class");
                CheckResult(dst.SetClass(ref stat.clsid), "Copy storage class");
                CheckResult(dst.Commit(0), "Copy commit");
                return true;
            }
            finally { Marshal.ReleaseComObject(dst); }
        }

        // ---------- pictures ----------
        public byte[] TryGetEmf(out string source)
        {
            source = "";
            ComTypes.IDataObject dobj = Obj as ComTypes.IDataObject;
            if (dobj == null) return null;
            ComTypes.FORMATETC fe = EmfFormat();
            ComTypes.STGMEDIUM med;
            try { dobj.GetData(ref fe, out med); }
            catch (Exception) { return null; }
            try
            {
                if (med.tymed != ComTypes.TYMED.TYMED_ENHMF || med.unionmember == IntPtr.Zero) return null;
                uint n = Native.GetEnhMetaFileBits(med.unionmember, 0, null);
                if (n == 0) return null;
                byte[] buf = new byte[n];
                Native.GetEnhMetaFileBits(med.unionmember, n, buf);
                source = IsRunning ? "live" : "cache";
                return buf;
            }
            finally { Native.ReleaseStgMedium(ref med); }
        }

        // Round 4: with the handler's picture cache removed, GetData is answered by the running Mnova itself
        // (a fresh picture including unsaved edits in ~25 ms; no save, no hidden document).
        public byte[] LiveMnovaPicture(out string how) { return LiveServerPicture(out how); }

        public byte[] LiveServerPicture(out string how)
        {
            how = "";
            if (Obj == null || !IsRunning) return null;
            IOleCache cache = Obj as IOleCache;
            int removed = 0;
            // .NET's IEnumSTATDATA carries a wrong IID, so the cache cannot be enumerated: connection ids are small integers.
            if (cache != null) for (int c = 1; c <= 64; c++) if (cache.Uncache(c) == 0) removed++;
            System.Diagnostics.Stopwatch sw = System.Diagnostics.Stopwatch.StartNew();
            string source;
            byte[] emf = TryGetEmf(out source);
            how = "live picture " + sw.ElapsedMilliseconds + " ms";
            return emf;
        }

        public void WriteCachedPicture(byte[] emf)
        {
            if (Obj == null || emf == null) return;
            selfCacheWrite = true;
            try { NativeSync.SetCachedPicture(Obj, emf, delegate(string m) { Log(m); }); }
            finally { selfCacheWrite = false; }
        }

        // Mnova: poll the running app (every ~1.2 s while it is being edited).
        public void LivePull()
        {
            if (Obj == null) return;
            if (IsRunning)
            {
                string how; byte[] emf = null;
                try { emf = LiveServerPicture(out how); } catch (Exception ex) { how = ex.GetType().Name + ": " + ex.Message; }
                if (emf != null) { ApplyPreview(emf, how, 0); return; }
            }
            RetryPendingPreview();
        }

        // ChemDraw (and objects that are not running): ask the object for its picture.
        public void RefreshPreview(string reason)
        {
            if (Obj == null) return;
            if (Kind == "Mnova" && IsRunning) { LivePull(); return; }
            string source;
            byte[] emf = TryGetEmf(out source);
            if (emf == null) { if (IsRunning) Log("no picture available (" + reason + ")"); return; }   // after a close the cache may be empty: nothing to do
            ApplyPreview(emf, reason + ", " + source, 0);
        }

        // Paste and file import need to finish synchronously. Live callbacks pass zero and let the timer retry.
        public bool ApplyPreview(byte[] emf, string source, int retries = NativeSync.FileWriteRetries)
        {
            string h = NativeSync.EmfContentHash(emf);
            LastPreviewEmf = emf;
            if (h == LastPreviewHash && !previewPending) return false;
            string previous = Info.PreviewSha1, previousEmf = Info.PreviewEmfSha1;
            try
            {
                Info.PreviewSha1 = NativeSync.WritePreview(Info.Dir, emf, 1600, retries);
                Info.PreviewEmfSha1 = NativeSync.Sha1(emf);
                Info.Touch("ESI"); Info.Save(retries);
            }
            catch (Exception ex)
            {
                Info.PreviewSha1 = previous; Info.PreviewEmfSha1 = previousEmf;
                if (!previewPending) Log("could not write the preview: " + ex.Message);
                previewPending = true;
                return false;
            }
            previewPending = false;
            LastPreviewHash = h;
            LastPreviewChange = DateTime.Now;
            Log("preview updated (" + source + ", " + emf.Length + " bytes)");
            host.OnPreviewChanged(this);
            return true;
        }

        internal bool RetryPendingPreview(int retries = 0)
        {
            return !previewPending || ApplyPreview(LastPreviewEmf, "retry pending preview", retries);
        }

        void RestorePreviewHash()
        {
            LastPreviewHash = "";
            if (string.IsNullOrEmpty(Info.PreviewEmfSha1)) return;
            try
            {
                byte[] emf = File.ReadAllBytes(Path.Combine(Info.Dir, "preview.emf"));
                if (NativeSync.Sha1(emf) == Info.PreviewEmfSha1 && NativeSync.Sha1(File.ReadAllBytes(Info.PreviewPng)) == Info.PreviewSha1)
                    LastPreviewHash = NativeSync.EmfContentHash(emf);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        // Round 4: one Mnova save sends OnViewChange + OnDataChange + OnSave within ~200 ms: merge them (400 ms).
        void QueueRefresh(string reason)
        {
            if (Kind != "Mnova")
            {
                if (refreshQueued) return;
                refreshQueued = true;
                host.RunOnUi(delegate { refreshQueued = false; RefreshPreview(reason); });
                return;
            }
            host.RunOnUi(delegate
            {
                if (Obj == null) return;
                mergeReason = mergeReason.Length == 0 ? reason : mergeReason + "+" + reason;
                if (mergeTimer == null)
                {
                    mergeTimer = new System.Windows.Forms.Timer();
                    mergeTimer.Interval = 400;
                    mergeTimer.Tick += delegate { mergeTimer.Stop(); string r = mergeReason; mergeReason = ""; RefreshPreview(r); };
                }
                mergeTimer.Stop(); mergeTimer.Start();
            });
        }

        // ---------- IOleClientSite ----------
        public int SaveObject() { Log("app asks to save"); return SaveNow("SaveObject", false) ? Native.S_OK : Native.E_FAIL; }
        public int GetMoniker(uint dwAssign, uint dwWhichMoniker, out IntPtr ppmk) { ppmk = IntPtr.Zero; return Native.E_NOTIMPL; }
        public int GetContainer(out IntPtr ppContainer) { ppContainer = IntPtr.Zero; return Native.E_NOINTERFACE; }
        public int ShowObject() { return Native.S_OK; }
        public int OnShowWindow(bool fShow)
        {
            ServerWindowShown = fShow;
            Log("app window " + (fShow ? "shown" : "hidden"));
            if (fShow) host.RunOnUi(delegate { host.OnServerWindowShown(this); });
            return Native.S_OK;
        }
        public int RequestNewObjectLayout() { return Native.E_NOTIMPL; }

        // ---------- IAdviseSink (asynchronous: no outgoing COM calls in here) ----------
        public void OnDataChange(ref ComTypes.FORMATETC format, ref ComTypes.STGMEDIUM stgmedium) { QueueRefresh("OnDataChange"); }
        public void OnViewChange(int aspect, int index) { if (!selfCacheWrite) QueueRefresh("OnViewChange"); }
        public void OnRename(ComTypes.IMoniker moniker) { }
        public void OnSave() { QueueRefresh("OnSave"); }
        public void OnClose()
        {
            Log("app closed the object");
            ServerWindowShown = false;
            ClosedByServer = true;
            host.RunOnUi(delegate { host.OnServerClosed(this); });
        }
    }

    // Client site for hidden helper objects (rebuilding previews): never asks anything.
    [ComVisible(true)]
    public class QuietSite : IOleClientSite
    {
        public int SaveObject() { return Native.S_OK; }
        public int GetMoniker(uint dwAssign, uint dwWhichMoniker, out IntPtr ppmk) { ppmk = IntPtr.Zero; return Native.E_NOTIMPL; }
        public int GetContainer(out IntPtr ppContainer) { ppContainer = IntPtr.Zero; return Native.E_NOINTERFACE; }
        public int ShowObject() { return Native.S_OK; }
        public int OnShowWindow(bool fShow) { return Native.S_OK; }
        public int RequestNewObjectLayout() { return Native.E_NOTIMPL; }
    }
}
