// ESI (Editor Supporting Information) - the document editor on the right: a WebView2 showing web\editor\index.html.
// Local only: https://rw-app.example/ is mapped to web\editor and https://rw-doc.example/ to the open project
// folder; every other navigation is cancelled (links open in the default browser / the file's program).
// Ctrl+V reaches the desktop program before the page (WebView2 hands accelerator keys to the control's KeyDown),
// so Mnova / ChemDraw objects on the clipboard are embedded here, not pasted as pictures by the browser. C# 5.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ResearchWorkspace
{
    public class EditorHost
    {
        public const string AppHost = "rw-app.example", DocHost = "rw-doc.example";
        public readonly WebView2 View;
        public event Action<Dictionary<string, object>, CoreWebView2WebMessageReceivedEventArgs> Message;
        public event Action<string> Failed;
        public Func<bool> PasteHook;      // returns true if the desktop program handled the paste
        CoreWebView2 core;
        CoreWebView2Environment env;
        static bool loaderConfigured;
        internal CoreWebView2Environment BrowserEnvironment { get { return env; } }
        readonly string entryPage;
        string docFolder;
        bool allowAppNavigation = true;

        public EditorHost(string entryPage = "index.html")
        {
            this.entryPage = entryPage;
            View = new WebView2();
            View.Dock = DockStyle.Fill;
            View.DefaultBackgroundColor = Color.White;
            View.KeyDown += delegate(object s, KeyEventArgs e)
            {
                bool paste = (e.Control && !e.Alt && !e.Shift && e.KeyCode == Keys.V) || (e.Shift && !e.Control && e.KeyCode == Keys.Insert);
                if (!paste || PasteHook == null) return;
                if (PasteHook()) { e.Handled = true; e.SuppressKeyPress = true; }
            };
        }

        public bool IsReady { get { return core != null; } }

        public async void Start(string webDir, string lang, CoreWebView2Environment shared = null)
        {
            try
            {
                if (!loaderConfigured)
                {
                    CoreWebView2Environment.SetLoaderDllFolderPath(AppPaths.AppDir);
                    loaderConfigured = true;
                }
                string version = CoreWebView2Environment.GetAvailableBrowserVersionString(null);
                Log.Write("editor: WebView2 runtime " + version);
                CoreWebView2EnvironmentOptions opts = new CoreWebView2EnvironmentOptions(null, lang == "en" ? "en-US" : "zh-CN", null, false, null);
                env = shared ?? await CoreWebView2Environment.CreateAsync(null, AppPaths.WebViewDataDir, opts);
                await View.EnsureCoreWebView2Async(env);
                core = View.CoreWebView2;
                CoreWebView2Settings s = core.Settings;
                s.IsStatusBarEnabled = false;
                s.IsGeneralAutofillEnabled = false;
                s.IsPasswordAutosaveEnabled = false;
                s.IsSwipeNavigationEnabled = false;
                s.IsReputationCheckingRequired = false;   // no SmartScreen look-ups of our local pages
                s.AreDevToolsEnabled = true;               // development build (View menu); off in releases
                s.AreDefaultContextMenusEnabled = true;
                s.IsZoomControlEnabled = true;
                // the browser's own keys off (D26): Ctrl+F / Ctrl+H open our find and replace, F5 / Ctrl+R would reload the
                // editor (undo history gone), Ctrl+P would print the bare page; editing keys (copy, paste, undo) stay
                s.AreBrowserAcceleratorKeysEnabled = false;
                core.SetVirtualHostNameToFolderMapping(AppHost, webDir, CoreWebView2HostResourceAccessKind.Allow);
                // The project folder changes while the page stays loaded; a folder mapping added after the page loaded
                // was not applied to its images (net::ERR_NAME_NOT_RESOLVED, first test run), so files of the open
                // project are served by us: always the current folder, never cached, nothing outside the folder.
                core.AddWebResourceRequestedFilter("https://" + DocHost + "/*", CoreWebView2WebResourceContext.All);
                core.WebResourceRequested += OnDocResource;
                core.WebMessageReceived += OnWebMessage;
                core.NavigationStarting += OnNavigationStarting;
                core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; OpenLink(e.Uri); };
                core.ProcessFailed += delegate(object sender, CoreWebView2ProcessFailedEventArgs e)
                {
                    Log.Write("editor: WebView2 process failed: " + e.ProcessFailedKind + " (" + e.Reason + ")");
                    Action<string> f = Failed; if (f != null) f("process-failed:" + e.ProcessFailedKind);
                };
                allowAppNavigation = true;
                core.Navigate("https://" + AppHost + "/" + entryPage);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                Log.Write("editor: WebView2 runtime not found");
                Action<string> f = Failed; if (f != null) f("runtime-missing");
            }
            catch (Exception ex)
            {
                Log.Write("editor: start failed: " + ex);
                Action<string> f = Failed; if (f != null) f(ex.Message);
            }
        }

        // Reload the page itself (after a crash of the browser process).
        public void ReloadPage()
        {
            if (core == null) return;
            allowAppNavigation = true;
            core.Navigate("https://" + AppHost + "/" + entryPage);
        }

        public void SetDocumentFolder(string dir)
        {
            docFolder = dir == null ? null : Path.GetFullPath(dir).TrimEnd('\\');
            Log.Write("editor: document folder: " + docFolder);
        }

        void OnDocResource(object sender, CoreWebView2WebResourceRequestedEventArgs e)
        {
            try
            {
                Uri u = new Uri(e.Request.Uri);
                if (!u.Host.Equals(DocHost, StringComparison.OrdinalIgnoreCase)) return;
                string full = null;
                if (docFolder != null)
                {
                    string rel = Uri.UnescapeDataString(u.AbsolutePath).TrimStart('/').Replace('/', '\\');
                    full = Path.GetFullPath(Path.Combine(docFolder, rel));
                    if (!full.StartsWith(docFolder + "\\", StringComparison.OrdinalIgnoreCase) || !File.Exists(full)) full = null;
                }
                if (full == null)
                {
                    e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "Cache-Control: no-store");
                    return;
                }
                byte[] data = u.Query == "?rw-check-picture=1" ? NativeSync.ReadFileSharedOnce(full) : NativeSync.ReadFileShared(full);
                e.Response = env.CreateWebResourceResponse(new MemoryStream(data), 200, "OK",
                    "Content-Type: " + MimeType(full) + "\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: https://" + AppHost);
            }
            catch (Exception ex)
            {
                Log.Write("editor: could not serve " + e.Request.Uri + ": " + ex.Message);
                try { e.Response = env.CreateWebResourceResponse(null, 500, "Error", "Cache-Control: no-store"); } catch { }
            }
        }

        static string MimeType(string path)
        {
            switch (Path.GetExtension(path).ToLowerInvariant())
            {
                case ".png": return "image/png";
                case ".jpg": case ".jpeg": return "image/jpeg";
                case ".gif": return "image/gif";
                case ".webp": return "image/webp";
                case ".svg": return "image/svg+xml";
                case ".bmp": return "image/bmp";
                case ".pdf": return "application/pdf";
                case ".md": case ".txt": return "text/plain; charset=utf-8";
                default: return "application/octet-stream";
            }
        }

        // The document page printed to a PDF (only when Word is not installed; D25): A4, the document's orientation,
        // 2.54 cm margins, without the browser's own header and footer. The page's print styles hide the toolbar.
        public async Task<bool> PrintToPdf(string path, PageSetup page)
        {
            if (core == null || env == null) return false;
            CoreWebView2PrintSettings s = env.CreatePrintSettings();
            s.Orientation = page.Landscape ? CoreWebView2PrintOrientation.Landscape : CoreWebView2PrintOrientation.Portrait;
            s.PageWidth = page.WidthCm / 2.54; s.PageHeight = page.HeightCm / 2.54;
            s.MarginTop = page.TopCm / 2.54; s.MarginBottom = page.BottomCm / 2.54; s.MarginLeft = page.LeftCm / 2.54; s.MarginRight = page.RightCm / 2.54;
            s.ShouldPrintBackgrounds = true;
            s.ShouldPrintHeaderAndFooter = false;
            return await core.PrintToPdfAsync(path, s);
        }

        internal async Task<bool> MatchesExportView(int generation, int revision, string markdown)
        {
            if (core == null) return false;
            string result = await View.ExecuteScriptAsync("window.rw && window.rw.exportView ? window.rw.exportView() : null");
            if (string.IsNullOrEmpty(result) || result == "null") return false;
            var view = Json.Read(result);
            return Json.Int(view, "gen") == generation && Json.Int(view, "layoutRevision") == revision &&
                Json.Str(view, "markdown") == markdown;
        }

        internal async Task<bool> IsWordImportReady(string requestId)
        {
            if (core == null) return false;
            return await View.ExecuteScriptAsync("window.rw && window.rw.wordImportReady(" + Json.Write(requestId) + ")") == "true";
        }

        internal Task<Dictionary<string, object>> CaptureWordCopy(int generation)
        {
            var request = Msg("requestWordCopy");
            request["requestId"] = Guid.NewGuid().ToString("N");
            request["gen"] = generation;
            return RequestReplyAsync(request, "wordCopyView", 5000);
        }

        internal async Task<Dictionary<string, object>> RequestReplyAsync(Dictionary<string, object> message, string replyType, int timeoutMs)
        {
            var ready = new TaskCompletionSource<Dictionary<string, object>>(TaskCreationOptions.RunContinuationsAsynchronously);
            string request = Json.Str(message, "requestId");
            Action<Dictionary<string, object>, CoreWebView2WebMessageReceivedEventArgs> receive = (reply, args) =>
            {
                if (Json.Str(reply, "type") == replyType && Json.Str(reply, "requestId") == request)
                    ready.TrySetResult(reply);
            };
            Message += receive;
            try
            {
                Post(message);
                if (await Task.WhenAny(ready.Task, Task.Delay(timeoutMs)) != ready.Task) throw new TimeoutException(replyType);
                return await ready.Task;
            }
            finally { Message -= receive; }
        }

        internal async Task<byte[]> ConvertWebpToPng(byte[] source)
        {
            var message = Msg("convertWebp");
            message["requestId"] = Guid.NewGuid().ToString("N");
            message["data"] = Convert.ToBase64String(source);
            var reply = await RequestReplyAsync(message, "webpConverted", 30000);
            if (Json.Str(reply, "ok") != "True") throw new IOException(Json.Str(reply, "error"));
            return Convert.FromBase64String(Json.Str(reply, "data"));
        }

        public void Post(Dictionary<string, object> msg)
        {
            if (core == null) return;
            try { core.PostWebMessageAsJson(Json.Write(msg)); }
            catch (Exception ex) { Log.Write("editor: post failed: " + ex.Message); }
        }

        public static Dictionary<string, object> Msg(string type)
        {
            Dictionary<string, object> m = new Dictionary<string, object>();
            m["type"] = type;
            return m;
        }

        // Ask the page for its current Markdown and wait (keeps processing messages) - used before closing.
        public string FlushSync(int timeoutMs)
        {
            if (core == null) return null;
            try
            {
                Task<string> t = View.ExecuteScriptAsync("window.rw && window.rw.flush ? window.rw.flush() : null");
                Stopwatch sw = Stopwatch.StartNew();
                while (!t.IsCompleted && sw.ElapsedMilliseconds < timeoutMs) { Application.DoEvents(); System.Threading.Thread.Sleep(10); }
                if (!t.IsCompleted || t.IsFaulted) return null;
                object v = new System.Web.Script.Serialization.JavaScriptSerializer { MaxJsonLength = int.MaxValue }.DeserializeObject(t.Result);
                return v as string;
            }
            catch (Exception ex) { Log.Write("editor: flush failed: " + ex.Message); return null; }
        }

        public void OpenDevTools() { if (core != null) core.OpenDevToolsWindow(); }

        void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            Dictionary<string, object> m;
            try { m = Json.Read(e.TryGetWebMessageAsString()); }
            catch (Exception ex) { Log.Write("editor: bad message: " + ex.Message); return; }
            Action<Dictionary<string, object>, CoreWebView2WebMessageReceivedEventArgs> h = Message;
            if (h != null) h(m, e);
        }

        void OnNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            string uri = e.Uri ?? "";
            if (allowAppNavigation && uri.StartsWith("https://" + AppHost + "/", StringComparison.OrdinalIgnoreCase)) { allowAppNavigation = false; return; }
            e.Cancel = true;   // the editor page never navigates away (no reload either: the document lives in the page)
            OpenLink(uri);
        }

        // A link the user activated in the document.
        void OpenLink(string uri)
        {
            try
            {
                Uri u;
                if (!Uri.TryCreate(uri, UriKind.Absolute, out u)) return;
                if ((u.Scheme == "https" || u.Scheme == "http") && !u.Host.EndsWith(".example", StringComparison.OrdinalIgnoreCase))
                {
                    Log.Write("editor: opening web link in the default browser: " + uri);
                    Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true });
                    return;
                }
                if (u.Host.Equals(DocHost, StringComparison.OrdinalIgnoreCase) && docFolder != null)
                {
                    string rel = Uri.UnescapeDataString(u.AbsolutePath).TrimStart('/').Replace('/', '\\');
                    string full = Path.GetFullPath(Path.Combine(docFolder, rel));
                    if (!full.StartsWith(docFolder + "\\", StringComparison.OrdinalIgnoreCase) || !File.Exists(full)) return;
                    string ext = Path.GetExtension(full).ToLowerInvariant();
                    string[] open = { ".mnova", ".cdx", ".cdxml", ".png", ".jpg", ".jpeg", ".gif", ".pdf", ".md", ".txt", ".csv", ".docx", ".xlsx", ".pptx" };
                    if (Array.IndexOf(open, ext) >= 0) Process.Start(new ProcessStartInfo(full) { UseShellExecute = true });
                    else Process.Start("explorer.exe", "/select,\"" + full + "\"");
                    Log.Write("editor: opened project file " + full);
                }
            }
            catch (Exception ex) { Log.Write("editor: could not open link " + uri + ": " + ex.Message); }
        }
    }
}
