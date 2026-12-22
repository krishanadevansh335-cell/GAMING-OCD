using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using Playnite.SDK;
using Playnite.SDK.Events;
using Playnite.SDK.Plugins;

namespace GccGameModePlugin
{
    public sealed class GccGameModePlugin : GenericPlugin
    {
        private static readonly Guid PluginId = new Guid("c77ee884-9c60-4aa9-9c72-765c4b2694f3");
        private readonly ILogger logger;
        private readonly object sessionLock = new object();
        private bool sessionStartedByThisPlugin;
        private Guid? startedGameId;

        public override Guid Id => PluginId;

        public GccGameModePlugin(IPlayniteAPI api) : base(api)
        {
            logger = api.CreateLogger();
        }

        public override void OnApplicationStarted(OnApplicationStartedEventArgs args)
        {
            // `resume` is the CLI's stale-only recovery operation. It will not
            // disturb a game that is still running when Playnite starts.
            var result = RunCli("resume");
            if (!result.Success)
            {
                logger.Warn($"GCC startup recovery did not complete: {Describe(result)}");
                return;
            }

            logger.Info($"GCC startup recovery: {ReadJsonString(result.StandardOutput, "status") ?? "unknown"}");
        }

        public override void OnGameStarted(OnGameStartedEventArgs args)
        {
            if (args == null || args.Game == null || args.StartedProcessId <= 0)
            {
                logger.Warn("GCC session was not started because Playnite did not provide a valid game process ID.");
                return;
            }

            string executablePath;
            try
            {
                using (var gameProcess = Process.GetProcessById(args.StartedProcessId))
                {
                    executablePath = gameProcess.MainModule.FileName;
                }
            }
            catch (Exception exception)
            {
                logger.Warn($"GCC could not identify the started game process: {exception.Message}");
                return;
            }

            if (string.IsNullOrWhiteSpace(executablePath) || !File.Exists(executablePath))
            {
                logger.Warn("GCC skipped the session because the started process executable could not be verified.");
                return;
            }

            var result = RunCli(
                "start",
                "--game-pid", args.StartedProcessId.ToString(),
                "--game-exe", Path.GetFileName(executablePath),
                "--game-id", args.Game.Id.ToString("D"),
                "--owner", "playnite",
                "--owner-pid", Process.GetCurrentProcess().Id.ToString());

            if (result.Success && ReadJsonString(result.StandardOutput, "status") == "running")
            {
                lock (sessionLock)
                {
                    sessionStartedByThisPlugin = true;
                    startedGameId = args.Game.Id;
                }
                logger.Info($"GCC session started for {args.Game.Name} (PID {args.StartedProcessId}).");
            }
            else
            {
                logger.Warn($"GCC did not start a session for {args.Game.Name}: {Describe(result)}");
            }
        }

        public override void OnGameStopped(OnGameStoppedEventArgs args)
        {
            bool shouldStop;
            lock (sessionLock)
            {
                shouldStop = sessionStartedByThisPlugin && args != null && args.Game != null &&
                    startedGameId == args.Game.Id;
            }

            if (!shouldStop)
            {
                return;
            }

            var result = RunCli("stop");
            if (result.Success)
            {
                lock (sessionLock)
                {
                    sessionStartedByThisPlugin = false;
                    startedGameId = null;
                }
                logger.Info("GCC game session stopped and recovery completed.");
            }
            else
            {
                logger.Warn($"GCC could not stop the game session; startup recovery will retry: {Describe(result)}");
            }
        }

        private static string CliPath
        {
            get
            {
                return Path.Combine(
                    Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location),
                    "gcc-gamemode.exe");
            }
        }

        private static CliResult RunCli(params string[] arguments)
        {
            var executable = CliPath;
            if (!File.Exists(executable))
            {
                return new CliResult(false, "", $"CLI was not found beside the plugin: {executable}");
            }

            var startInfo = new ProcessStartInfo
            {
                FileName = executable,
                Arguments = string.Join(" ", Array.ConvertAll(arguments, QuoteWindowsArgument)),
                WorkingDirectory = Path.GetDirectoryName(executable),
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };

            try
            {
                using (var process = new Process { StartInfo = startInfo })
                {
                    if (!process.Start())
                    {
                        return new CliResult(false, "", "CLI process did not start.");
                    }

                    var stdout = process.StandardOutput.ReadToEndAsync();
                    var stderr = process.StandardError.ReadToEndAsync();
                    if (!process.WaitForExit(15000))
                    {
                        process.Kill();
                        process.WaitForExit();
                        return new CliResult(false, stdout.Result, "CLI timed out after 15 seconds.");
                    }

                    process.WaitForExit();
                    return new CliResult(process.ExitCode == 0, stdout.Result, stderr.Result);
                }
            }
            catch (Exception exception)
            {
                return new CliResult(false, "", exception.Message);
            }
        }

        // ProcessStartInfo.Arguments is a command line string on .NET Framework.
        // Escape each argument using the Windows CreateProcess quoting rules;
        // no shell is involved and user supplied values remain a single argument.
        private static string QuoteWindowsArgument(string value)
        {
            if (value == null)
            {
                return "\"\"";
            }

            var result = new StringBuilder("\"");
            var backslashes = 0;
            foreach (var character in value)
            {
                if (character == '\\')
                {
                    backslashes++;
                }
                else if (character == '"')
                {
                    result.Append('\\', backslashes * 2 + 1);
                    result.Append('"');
                    backslashes = 0;
                }
                else
                {
                    result.Append('\\', backslashes);
                    result.Append(character);
                    backslashes = 0;
                }
            }

            result.Append('\\', backslashes * 2);
            result.Append('"');
            return result.ToString();
        }

        private static string ReadJsonString(string json, string key)
        {
            if (string.IsNullOrEmpty(json))
            {
                return null;
            }

            var pattern = "\\\"" + Regex.Escape(key) + "\\\"\\s*:\\s*\\\"(?<value>[^\\\"\\\\]*)\\\"";
            var match = Regex.Match(json, pattern);
            return match.Success ? match.Groups["value"].Value : null;
        }

        private static string Describe(CliResult result)
        {
            return string.IsNullOrWhiteSpace(result.Error)
                ? $"CLI exited unsuccessfully: {result.StandardOutput}"
                : result.Error;
        }

        private sealed class CliResult
        {
            public bool Success { get; }
            public string StandardOutput { get; }
            public string Error { get; }

            public CliResult(bool success, string standardOutput, string error)
            {
                Success = success;
                StandardOutput = standardOutput ?? "";
                Error = error ?? "";
            }
        }
    }
}
