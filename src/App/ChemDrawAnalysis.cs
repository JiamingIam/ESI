using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace ResearchWorkspace
{
    internal static class ChemDrawAnalysis
    {
        static readonly SemaphoreSlim Workers = new SemaphoreSlim(1);
        internal static async Task<Dictionary<string, object>> Read(string format, string data)
        {
            if ((format != "cdx" && format != "cdxml") || string.IsNullOrEmpty(data) || data.Length > 45 * 1024 * 1024)
                throw new InvalidDataException("Invalid ChemDraw fragment.");
            await Workers.WaitAsync();
            try
            {
                var fragment = Convert.FromBase64String(data);
                if (fragment.Length > 32 * 1024 * 1024) throw new InvalidDataException("ChemDraw fragment is too large.");
                using (var worker = new Process { StartInfo = new ProcessStartInfo(Path.Combine(Path.GetDirectoryName(typeof(Program).Assembly.Location),"ESI.Analysis.exe"), format) {
                    UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true,
                    StandardOutputEncoding = Encoding.UTF8 } })
                {
                    worker.Start();
                    var output = Exchange(worker, fragment);
                    if (await Task.WhenAny(output, Task.Delay(20000)) != output)
                    {
                        if (!worker.HasExited) worker.Kill();
                        try { await output; } catch (IOException) { }
                        throw new TimeoutException("ChemDraw Analysis timed out.");
                    }
                    string line;
                    try { line = await output; }
                    catch { if (!worker.HasExited) worker.Kill(); throw; }
                    if (!await Task.Run(() => worker.WaitForExit(1000)) && !worker.HasExited) worker.Kill();
                    if (string.IsNullOrWhiteSpace(line)) throw new IOException("ChemDraw Analysis closed without a result.");
                    var result = Json.Read(line);
                    if (Json.Str(result,"formula").Length == 0) throw new IOException(
                        string.IsNullOrEmpty(Json.Str(result,"error"))?"ChemDraw did not return an analysis.":Json.Str(result,"error"));
                    return result;
                }
            }
            finally { Workers.Release(); }
        }

        static async Task<string> Exchange(Process worker, byte[] fragment)
        {
            using (var input = worker.StandardInput.BaseStream)
                await input.WriteAsync(fragment, 0, fragment.Length).ConfigureAwait(false);
            return await worker.StandardOutput.ReadLineAsync().ConfigureAwait(false);
        }

    }
}
