using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
using System.Reflection;

[assembly: AssemblyTitle("Token Atlas")]
[assembly: AssemblyProduct("Token Atlas")]
[assembly: AssemblyDescription("Codex daily token calendar")]
[assembly: AssemblyVersion("1.3.1.0")]

internal static class Launcher {
    [STAThread]
    static int Main(string[] args) {
        string folder = AppDomain.CurrentDomain.BaseDirectory;
        bool snapshot = args.Length == 1 && args[0] == "--snapshot";
        try {
            string node = null;
            foreach (string dir in Environment.GetEnvironmentVariable("PATH").Split(';')) {
                string path = dir.Trim('"');
                if (!Path.IsPathRooted(path)) continue;
                string candidate = Path.Combine(path, "node.exe");
                if (File.Exists(candidate)) { node = candidate; break; }
            }
            if (node == null) throw new Exception("找不到 Node.js，请安装 22.15 或更高版本。");
            var start = new ProcessStartInfo(node, "server.mjs " + (snapshot ? "--snapshot" : "--open")) {
                WorkingDirectory = folder, UseShellExecute = false, CreateNoWindow = true
            };
            using (var process = Process.Start(start)) {
                if (process.WaitForExit(snapshot ? -1 : 1500) && process.ExitCode != 0)
                    throw new Exception("启动失败，请检查 Node.js 版本、项目文件和本机端口 43721。");
            }
            return 0;
        } catch (Exception error) {
            if (!snapshot) MessageBox.Show(error.Message, "Token Atlas", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }
    }
}
