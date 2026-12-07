using System;
using System.IO;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace ResearchWorkspace
{
    // These servers own the native document inside the complete compound file.
    // Different Origin releases in particular register different graph classes.
    public sealed class DrawingAdapter : AppAdapter
    {
        readonly string kind;
        public DrawingAdapter(string name) { kind = name; }
        public override string Kind { get { return kind; } }
        public override string ProcessName
        {
            get
            {
                if (kind == "Visio") return "VISIO";
                string executable = ExePath;
                return string.IsNullOrEmpty(executable) ? "Origin64" : Path.GetFileNameWithoutExtension(executable);
            }
        }
        internal bool AvailableForFileImport
        {
            get
            {
                if (Installed) return true;
                return kind == "Visio" ? Type.GetTypeFromProgID("Visio.Application") != null :
                    Type.GetTypeFromProgID("Origin.ApplicationSI") != null || Type.GetTypeFromProgID("Origin.Application") != null;
            }
        }
        public override Guid Clsid
        {
            get
            {
                foreach (string ext in kind == "Visio" ? new[] { ".vsdx", ".vsd" } : new[] { ".oggu", ".ogg" })
                    using (var key = Registry.ClassesRoot.OpenSubKey(ext))
                    {
                        string id = key == null ? null : key.GetValue(null) as string;
                        if (KindOf(id) != kind) continue;
                        Type t = Type.GetTypeFromProgID(id);
                        if (t != null) return t.GUID;
                    }
                return Guid.Empty;
            }
        }

        public static string KindOf(string id)
        {
            if (string.IsNullOrEmpty(id)) return "";
            if (Regex.IsMatch(id, @"^Visio\.Drawing(?:\.\d+)?$", RegexOptions.IgnoreCase)) return "Visio";
            if (Regex.IsMatch(id, @"^Origin(?:Lab)?(?:\d+(?:\.\d+)?)?(?:\.Graph(?:\.\d+)?)?$", RegexOptions.IgnoreCase)) return "Origin";
            return "";
        }

        // Some x64 Origin installations publish the graph server only in the 32-bit
        // CLSID view, although Windows activates it from either architecture.
        internal static string ClassValue(Guid clsid, string subkey)
        {
            string path = @"CLSID\" + clsid.ToString("B");
            if (!string.IsNullOrEmpty(subkey)) path += @"\" + subkey;
            foreach (RegistryView view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
                using (var root = RegistryKey.OpenBaseKey(RegistryHive.ClassesRoot, view))
                using (var key = root.OpenSubKey(path))
                {
                    string value = key == null ? null : key.GetValue(null) as string;
                    if (!string.IsNullOrWhiteSpace(value)) return value;
                }
            return "";
        }

        internal static string ProgramId(Guid clsid) { return ClassValue(clsid, "ProgID"); }

        internal static string KindForClass(Guid clsid)
        {
            string id = ProgramId(clsid), known = KindOf(id);
            if (known.Length != 0 || !id.StartsWith("Origin", StringComparison.OrdinalIgnoreCase)) return known;
            string name = ClassValue(clsid, "");
            return name.IndexOf("Origin", StringComparison.OrdinalIgnoreCase) >= 0 &&
                name.IndexOf("Graph", StringComparison.OrdinalIgnoreCase) >= 0 ? "Origin" : "";
        }

        public static bool UsesStorage(string kind) { return kind == "Origin" || kind == "Visio"; }

        public override void CloseObject(OleObject o)
        {
            if (o.IsRunning)
            {
                string source;
                byte[] preview = o.LiveServerPicture(out source);
                if (preview == null || !o.ApplyPreview(preview, "finish drawing"))
                {
                    // ApplyPreview returns false for a preview identical to the last one.
                    if (preview == null || NativeSync.EmfContentHash(preview) != o.LastPreviewHash)
                        throw new IOException(Strings.F("status_preview_write_failed", o.Info.Caption));
                }
            }
            o.SaveBeforeClose();
            if (o.IsRunning) OleObject.CheckResult(o.Obj.Close(Native.OLECLOSE_NOSAVE), "Close drawing");
            o.Release();
        }
    }
}
