using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32;
using System.Web.Script.Serialization;

namespace AsthenCentral
{
    public sealed class DashboardSnapshot
    {
        public bool Online { get; set; }
        public bool DiscordOnline { get; set; }
        public bool MinecraftOnline { get; set; }
        public bool SupabaseOnline { get; set; }
        public bool LocalControl { get; set; }
        public bool Remote { get; set; }
        public string BotState { get; set; }
        public string DiscordState { get; set; }
        public string DiscordDetail { get; set; }
        public string MinecraftState { get; set; }
        public string MinecraftDetail { get; set; }
        public string SupabaseState { get; set; }
        public string SupabaseDetail { get; set; }
        public string BotVersion { get; set; }
        public string MemoryMb { get; set; }
        public string CpuPercent { get; set; }
        public string GuildCount { get; set; }
        public string PendingCount { get; set; }
        public string ReceivedKits { get; set; }
        public string ListedKits { get; set; }
        public string SaleableKits { get; set; }
        public string RecentActivity { get; set; }
        public string FolderPath { get; set; }
    }

    public sealed class UpdateInfo
    {
        public string Current { get; set; }
        public string Latest { get; set; }
        public string Notes { get; set; }
        public string AssetUrl { get; set; }
        public string Sha256 { get; set; }
        public string ReleaseUrl { get; set; }
        public bool Available { get; set; }
    }

    public sealed class CentralService : IDisposable
    {
        public static string AppVersion
        {
            get
            {
                Version version = typeof(CentralService).Assembly.GetName().Version;
                return version == null ? "0.0.0" : version.ToString(3);
            }
        }
        private const string Repository = "contatorzlkz-prog/BOT-ASTHEN";
        private const string BotManifestUrl = "https://raw.githubusercontent.com/contatorzlkz-prog/BOT-ASTHEN/main/desktop/update-bot.json";
        private const string AppManifestUrl = "https://raw.githubusercontent.com/contatorzlkz-prog/BOT-ASTHEN/main/desktop/update-central.json";
        private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private readonly JavaScriptSerializer json = new JavaScriptSerializer();
        private readonly HttpClient http;
        private readonly object processLock = new object();
        private Process botProcess;
        private string lastActivity = "Aguardando atividade.";
        private bool disposed;

        public event Action<string> LogReceived;
        public event Action ProcessChanged;

        public string HomePath { get; private set; }
        public string BotPath { get; private set; }
        public string LogPath { get; private set; }
        public string EnvPath { get { return Path.Combine(BotPath, ".env"); } }
        public bool IsLocalRunning
        {
            get
            {
                lock (processLock)
                {
                    try { return botProcess != null && !botProcess.HasExited; }
                    catch { return false; }
                }
            }
        }

        public CentralService()
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            http = new HttpClient();
            http.Timeout = TimeSpan.FromSeconds(12);
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            HomePath = Path.Combine(local, "br.com.asthen.central");
            LogPath = Path.Combine(HomePath, "logs");
            Directory.CreateDirectory(HomePath);
            Directory.CreateDirectory(LogPath);
            BotPath = ResolveBotPath();
            Directory.CreateDirectory(BotPath);
            EnsureDefaultEnv();
            LoadRecentActivity();
        }

        private string ResolveBotPath()
        {
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string link = Path.Combine(local, "ASTHEN Central", "bot-path.txt");
            if (File.Exists(link))
            {
                try
                {
                    string candidate = File.ReadAllText(link).Trim();
                    if (IsBotFolder(candidate)) return candidate;
                }
                catch { }
            }
            return Path.Combine(HomePath, "bot");
        }

        private static bool IsBotFolder(string path)
        {
            return !String.IsNullOrWhiteSpace(path)
                && File.Exists(Path.Combine(path, "src", "index.js"))
                && File.Exists(Path.Combine(path, "package.json"));
        }

        public void EnsureDefaultEnv()
        {
            string file = EnvPath;
            if (File.Exists(file)) return;
            string template =
                "# Configuração local do ASTHEN BOT. Não compartilhe este arquivo.\r\n" +
                "DISCORD_TOKEN=\r\nCLIENT_ID=\r\nGUILD_ID=\r\n" +
                "DKB_HOST=127.0.0.1\r\nDKB_PORT=8787\r\nDKB_SECRET=\r\n" +
                "SUPABASE_URL=\r\nSUPABASE_SECRET_KEY=\r\n" +
                "SUPABASE_TABLE=asthen_bot_state\r\n" +
                "SUPABASE_WEEKLY_STOCK_TABLE=asthen_bot_weekly_stock\r\n" +
                "ASTHEN_VERBOSE_LOGS=0\r\n";
            File.WriteAllText(file, template, new UTF8Encoding(false));
        }

        public async Task PrepareAsync()
        {
            await Task.Run(() =>
            {
                string source = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "resources", "bot");
                if (!Directory.Exists(source) || !File.Exists(Path.Combine(source, "VERSION.txt")))
                {
                    if (!IsBotFolder(BotPath))
                        AppendLog("Central", "Pacote inicial não encontrado. Selecione a pasta do bot.");
                    return;
                }

                string sourceVersion = ReadVersion(Path.Combine(source, "VERSION.txt"));
                string targetVersion = ReadVersion(Path.Combine(BotPath, "VERSION.txt"));
                bool complete = File.Exists(Path.Combine(BotPath, "node.exe"))
                    && File.Exists(Path.Combine(BotPath, "node_modules", "discord.js", "package.json"))
                    && File.Exists(Path.Combine(BotPath, "node_modules", "dotenv", "package.json"));
                if (IsNewer(targetVersion, sourceVersion))
                {
                    if (!complete)
                    {
                        CopyFileIfMissing(Path.Combine(source, "node.exe"), Path.Combine(BotPath, "node.exe"));
                        CopyDirectory(Path.Combine(source, "node_modules"), Path.Combine(BotPath, "node_modules"), true);
                    }
                    AppendLog("Central", "A versão instalada do bot é mais recente que a versão incluída. Mantida sem downgrade.");
                }
                else if (targetVersion != sourceVersion || !complete)
                {
                    Directory.CreateDirectory(BotPath);
                    if (IsBotFolder(BotPath) && !String.IsNullOrWhiteSpace(targetVersion))
                    {
                        string backup = Path.Combine(BotPath, "backups", "updates",
                            "initial-" + targetVersion + "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss"));
                        Directory.CreateDirectory(Path.GetDirectoryName(backup));
                        CopyManagedBot(BotPath, backup, true);
                    }
                    RemoveManagedBotFiles(BotPath);
                    CopyManagedBot(source, BotPath, false);
                    AppendLog("Central", "Arquivos e runtime local do bot preparados.");
                }

                Directory.CreateDirectory(Path.Combine(BotPath, "data"));
                Directory.CreateDirectory(Path.Combine(BotPath, "backups"));
                Directory.CreateDirectory(LogPath);
                EnsureDefaultEnv();
                SaveBotLink();
            });
        }

        private static string ReadVersion(string path)
        {
            try { return File.ReadAllText(path).Trim(); } catch { return ""; }
        }

        private static bool IsNewer(string a, string b)
        {
            Version av, bv;
            return Version.TryParse(a, out av) && Version.TryParse(b, out bv) && av > bv;
        }

        private static void CopyFileIfMissing(string source, string target)
        {
            if (!File.Exists(source) || File.Exists(target)) return;
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            File.Copy(source, target, false);
        }

        private static readonly string[] PreservedRoot = { ".env", "data", "backups", "plugins", "logs", "cloudflared.exe", "npm" };

        private static void CopyManagedBot(string source, string target, bool backupMode)
        {
            Directory.CreateDirectory(target);
            foreach (string directory in Directory.GetDirectories(source))
            {
                string name = Path.GetFileName(directory);
                if (!backupMode && PreservedRoot.Any(x => String.Equals(x, name, StringComparison.OrdinalIgnoreCase))) continue;
                if (backupMode && PreservedRoot.Any(x => String.Equals(x, name, StringComparison.OrdinalIgnoreCase))) continue;
                CopyDirectory(directory, Path.Combine(target, name), true);
            }
            foreach (string file in Directory.GetFiles(source))
            {
                string name = Path.GetFileName(file);
                if (PreservedRoot.Any(x => String.Equals(x, name, StringComparison.OrdinalIgnoreCase))) continue;
                Directory.CreateDirectory(target);
                File.Copy(file, Path.Combine(target, name), true);
            }
        }

        private static void CopyDirectory(string source, string target, bool overwrite)
        {
            if (!Directory.Exists(source)) return;
            Directory.CreateDirectory(target);
            foreach (string file in Directory.GetFiles(source))
                File.Copy(file, Path.Combine(target, Path.GetFileName(file)), overwrite);
            foreach (string directory in Directory.GetDirectories(source))
                CopyDirectory(directory, Path.Combine(target, Path.GetFileName(directory)), overwrite);
        }

        private static readonly string[] ManagedNames = {
            "src", "bot-integration", "windows", "linux", "docs", "assets", "supabase", "test",
            "node_modules", "package.json", "package-lock.json", "VERSION.txt", "README.md",
            "CHANGELOG.md", "node.exe", "npm", "INICIAR.bat", "INSTALAR.bat",
            "INICIAR-TUNEL.bat", "RESTAURAR.bat", "INSTALAR-AUTOSTART.bat", "REMOVER-AUTOSTART.bat"
        };

        private void RemoveManagedBotFiles(string folder)
        {
            foreach (string name in ManagedNames)
            {
                string path = Path.Combine(folder, name);
                try
                {
                    if (Directory.Exists(path)) Directory.Delete(path, true);
                    else if (File.Exists(path)) File.Delete(path);
                }
                catch (Exception ex)
                {
                    throw new IOException("Não foi possível substituir " + name + ". Feche o bot e tente novamente.", ex);
                }
            }
        }

        private void SaveBotLink()
        {
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string folder = Path.Combine(local, "ASTHEN Central");
            Directory.CreateDirectory(folder);
            File.WriteAllText(Path.Combine(folder, "bot-path.txt"), BotPath, new UTF8Encoding(false));
        }

        public void SetBotFolder(string folder)
        {
            if (!IsBotFolder(folder)) throw new InvalidOperationException("Escolha a pasta raiz do bot (src/index.js + package.json).");
            if (IsLocalRunning) throw new InvalidOperationException("Pare o bot antes de trocar a pasta.");
            BotPath = Path.GetFullPath(folder);
            SaveBotLink();
            EnsureDefaultEnv();
            AppendLog("Central", "Pasta do ASTHEN BOT vinculada.");
        }

        public async Task StartBotAsync()
        {
            if (IsLocalRunning) return;
            await PrepareAsync();
            if (!IsBotFolder(BotPath)) throw new InvalidOperationException("O ASTHEN BOT não foi encontrado. Selecione a pasta.");
            string node = Path.Combine(BotPath, "node.exe");
            if (!File.Exists(node)) throw new InvalidOperationException("Node.js local não encontrado. Reinstale a Central ou prepare o bot.");
            ProcessStartInfo info = new ProcessStartInfo
            {
                FileName = node,
                Arguments = "src/index.js",
                WorkingDirectory = BotPath,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            info.EnvironmentVariables["ASTHEN_MANAGER_MODE"] = "1";
            info.EnvironmentVariables["ASTHEN_DATA_DIR"] = Path.Combine(BotPath, "data");
            info.EnvironmentVariables["ASTHEN_VERBOSE_LOGS"] = "0";
            Process process = new Process { StartInfo = info, EnableRaisingEvents = true };
            process.OutputDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) AppendLog("ASTHEN BOT", e.Data); };
            process.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e) { if (e.Data != null) AppendLog("Erro do bot", e.Data); };
            process.Exited += delegate { AppendLog("Central", "O processo do ASTHEN BOT foi encerrado."); ProcessChanged?.Invoke(); };
            if (!process.Start()) throw new InvalidOperationException("O Windows não conseguiu iniciar o bot.");
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            lock (processLock) botProcess = process;
            AppendLog("Central", "Bot iniciado em segundo plano. Aguardando o Discord.");
            ProcessChanged?.Invoke();
        }

        public async Task StopBotAsync()
        {
            Process process;
            lock (processLock) process = botProcess;
            if (process == null || process.HasExited)
                throw new InvalidOperationException("O bot não foi iniciado por esta Central.");
            try
            {
                if (process.StartInfo.RedirectStandardInput)
                {
                    await process.StandardInput.WriteLineAsync("shutdown");
                    await process.StandardInput.FlushAsync();
                }
            }
            catch { }
            bool exited = await Task.Run(() => process.WaitForExit(22000));
            if (!exited)
            {
                try
                {
                    Process killer = Process.Start(new ProcessStartInfo
                    {
                        FileName = "taskkill.exe",
                        Arguments = "/PID " + process.Id + " /T /F",
                        CreateNoWindow = true,
                        UseShellExecute = false,
                        WindowStyle = ProcessWindowStyle.Hidden
                    });
                    if (killer != null) killer.WaitForExit(5000);
                }
                catch { }
                try { if (!process.HasExited) process.Kill(); } catch { }
                AppendLog("Central", "Bot finalizado após não responder ao encerramento.");
            }
            lock (processLock) botProcess = null;
            try { process.Dispose(); } catch { }
            ProcessChanged?.Invoke();
        }

        public DashboardSnapshot GetLocalSnapshot()
        {
            return BuildDashboardAsync().GetAwaiter().GetResult();
        }

        public async Task<DashboardSnapshot> BuildDashboardAsync()
        {
            bool local = IsLocalRunning;
            string localPath = Path.Combine(BotPath, "data", "runtime-status.json");
            Dictionary<string, object> status = ReadStatusFile(localPath);
            bool localFresh = IsFresh(status);
            Dictionary<string, string> env = ReadEnv(EnvPath);
            bool supabaseReachable = false;
            Dictionary<string, object> shared = null;
            try
            {
                Tuple<bool, Dictionary<string, object>> remote = await ReadSharedPresenceAsync(env);
                supabaseReachable = remote.Item1;
                shared = remote.Item2;
            }
            catch { }
            bool remoteFresh = !localFresh && IsFresh(shared);
            Dictionary<string, object> chosen = localFresh ? status : (remoteFresh ? shared : status);
            Dictionary<string, object> discord = Child(chosen, "discord");
            Dictionary<string, object> minecraft = Child(chosen, "minecraft");
            Dictionary<string, object> process = Child(chosen, "process");

            DashboardSnapshot result = new DashboardSnapshot();
            result.LocalControl = local;
            result.Remote = remoteFresh && !local;
            result.Online = local || localFresh || remoteFresh;
            result.DiscordOnline = Bool(discord, "connected");
            result.MinecraftOnline = Bool(minecraft, "pluginOnline");
            result.SupabaseOnline = supabaseReachable;
            result.BotState = !result.Online ? "OFFLINE" : (result.DiscordOnline ? "ONLINE" : "CONECTANDO");
            result.DiscordState = result.DiscordOnline ? "Conectado" : (result.Online ? "Conectando" : "Offline");
            result.DiscordDetail = Text(discord, "username", result.Online ? "Aguardando conexão" : "Bot parado");
            bool bridge = Bool(minecraft, "apiRunning");
            result.MinecraftState = result.MinecraftOnline ? "Plugin conectado" : (bridge ? "Bridge ativa" : "Bridge offline");
            long received = Number(minecraft, "receivedKitCount");
            long listed = Number(minecraft, "listedKitCount");
            long saleable = Number(minecraft, "forSaleKitCount");
            result.MinecraftDetail = received > 0 || listed > 0
                ? received + " recebidos  ·  " + listed + " no catálogo  ·  " + saleable + " à venda"
                : (bridge ? "Aguardando sincronização dos kits" : "Sem contato recente do plugin");
            result.SupabaseState = supabaseReachable ? "Conectado" : "Sem resposta";
            result.SupabaseDetail = supabaseReachable ? "Estado compartilhado" : "Confira URL, chave e rede";
            result.BotVersion = Text(chosen, "botVersion", ReadVersion(Path.Combine(BotPath, "VERSION.txt")));
            result.MemoryMb = process != null && process.ContainsKey("rssMb") ? Number(process, "rssMb").ToString() : "—";
            result.CpuPercent = process != null && process.ContainsKey("cpuPercent") ? Convert.ToDouble(process["cpuPercent"], CultureInfo.InvariantCulture).ToString("0.0") : "—";
            result.GuildCount = chosen == null ? "—" : Number(discord, "guildCount").ToString();
            result.PendingCount = chosen == null ? "—" : Number(minecraft, "pending").ToString();
            result.ReceivedKits = received.ToString();
            result.ListedKits = listed.ToString();
            result.SaleableKits = saleable.ToString();
            result.RecentActivity = lastActivity;
            result.FolderPath = BotPath;
            return result;
        }

        private static Dictionary<string, object> ReadStatusFile(string path)
        {
            try { return ParseObject(File.ReadAllText(path)); }
            catch { return null; }
        }

        private bool IsFresh(Dictionary<string, object> item)
        {
            if (item == null || !Bool(item, "online")) return false;
            long expires = Number(item, "expiresAt");
            return expires > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        }

        private async Task<Tuple<bool, Dictionary<string, object>>> ReadSharedPresenceAsync(Dictionary<string, string> env)
        {
            string url = EnvValue(env, "SUPABASE_URL", "SUPABASE_PROJECT_URL").Trim().TrimEnd('/');
            string key = EnvValue(env, "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_KEY").Trim();
            if (String.IsNullOrWhiteSpace(url) || String.IsNullOrWhiteSpace(key)) return Tuple.Create(false, (Dictionary<string, object>)null);
            url = url.Replace("/rest/v1", "").Replace("/v1", "");
            if (!url.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return Tuple.Create(false, (Dictionary<string, object>)null);
            using (HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Get,
                url + "/rest/v1/asthen_runtime_presence?id=eq.main&select=payload&limit=1"))
            {
                request.Headers.Add("apikey", key);
                if (!key.StartsWith("sb_secret_", StringComparison.Ordinal)) request.Headers.Add("Authorization", "Bearer " + key);
                HttpResponseMessage response = await http.SendAsync(request);
                response.EnsureSuccessStatusCode();
                string body = await response.Content.ReadAsStringAsync();
                object value = json.DeserializeObject(body);
                object[] rows = value as object[];
                if (rows == null || rows.Length == 0) return Tuple.Create(true, (Dictionary<string, object>)null);
                Dictionary<string, object> row = rows[0] as Dictionary<string, object>;
                return Tuple.Create(true, row == null ? null : row.ContainsKey("payload") ? row["payload"] as Dictionary<string, object> : null);
            }
        }

        private static Dictionary<string, object> ParseObject(string value)
        {
            return new JavaScriptSerializer().DeserializeObject(value) as Dictionary<string, object>;
        }

        private static Dictionary<string, object> Child(Dictionary<string, object> value, string key)
        {
            if (value == null || !value.ContainsKey(key)) return null;
            return value[key] as Dictionary<string, object>;
        }

        private static bool Bool(Dictionary<string, object> value, string key)
        {
            if (value == null || !value.ContainsKey(key)) return false;
            return value[key] is bool && (bool)value[key];
        }

        private static long Number(Dictionary<string, object> value, string key)
        {
            if (value == null || !value.ContainsKey(key) || value[key] == null) return 0;
            try { return Convert.ToInt64(value[key], CultureInfo.InvariantCulture); } catch { return 0; }
        }

        private static string Text(Dictionary<string, object> value, string key, string fallback)
        {
            if (value == null || !value.ContainsKey(key) || value[key] == null) return fallback;
            string text = Convert.ToString(value[key], CultureInfo.InvariantCulture);
            return String.IsNullOrWhiteSpace(text) ? fallback : text;
        }

        public Dictionary<string, string> ReadEnv(string path)
        {
            Dictionary<string, string> values = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (!File.Exists(path)) return values;
            foreach (string raw in File.ReadAllLines(path))
            {
                string line = raw.Trim();
                if (line.Length == 0 || line.StartsWith("#")) continue;
                int split = line.IndexOf('=');
                if (split <= 0) continue;
                string key = line.Substring(0, split).Trim();
                string value = line.Substring(split + 1).Trim();
                if (value.Length >= 2 && value.StartsWith("\"") && value.EndsWith("\""))
                    value = value.Substring(1, value.Length - 2).Replace("\\\"", "\"").Replace("\\\\", "\\");
                else if (value.Length >= 2 && value.StartsWith("'") && value.EndsWith("'"))
                    value = value.Substring(1, value.Length - 2);
                values[key] = value;
            }
            return values;
        }

        private static string EnvValue(Dictionary<string, string> env, params string[] keys)
        {
            foreach (string key in keys) if (env.ContainsKey(key)) return env[key] ?? "";
            return "";
        }

        public async Task<string> FetchBotAvatarUrlAsync()
        {
            Dictionary<string, string> env = ReadEnv(EnvPath);
            string token = EnvValue(env, "DISCORD_TOKEN").Trim();
            if (String.IsNullOrWhiteSpace(token)) return null;
            using (HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Get, "https://discord.com/api/v10/users/@me"))
            {
                request.Headers.TryAddWithoutValidation("Authorization", "Bot " + token);
                HttpResponseMessage response = await http.SendAsync(request);
                response.EnsureSuccessStatusCode();
                Dictionary<string, object> data = ParseObject(await response.Content.ReadAsStringAsync());
                if (data == null) return null;
                string id = Text(data, "id", "");
                string avatar = Text(data, "avatar", "");
                if (String.IsNullOrWhiteSpace(id) || String.IsNullOrWhiteSpace(avatar)) return null;
                return "https://cdn.discordapp.com/avatars/" + id + "/" + avatar + ".png?size=128";
            }
        }

        public async Task<UpdateInfo> CheckUpdateAsync(bool app)
        {
            string current = app ? AppVersion : ReadVersion(Path.Combine(BotPath, "VERSION.txt"));
            string url = app ? AppManifestUrl : BotManifestUrl;
            using (HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Get, url + "?v=" + DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()))
            {
                request.Headers.TryAddWithoutValidation("Cache-Control", "no-cache");
                HttpResponseMessage response = await http.SendAsync(request);
                response.EnsureSuccessStatusCode();
                Dictionary<string, object> manifest = ParseObject(await response.Content.ReadAsStringAsync());
                string version = Text(manifest, "version", "");
                string asset = Text(manifest, "asset_url", "");
                string sha = Text(manifest, "sha256", "").ToLowerInvariant();
                string prefix = "https://github.com/" + Repository + "/releases/download/" + (app ? "central-v" : "v") + version + "/";
                Version currentVersion, latestVersion;
                if (!Version.TryParse(version, out latestVersion) || !Version.TryParse(current, out currentVersion))
                    throw new InvalidOperationException("Versão inválida no manifesto.");
                if (!asset.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) || sha.Length != 64 || sha.Any(c => !Uri.IsHexDigit(c)))
                    throw new InvalidOperationException("Manifesto não aponta para um arquivo oficial ou SHA-256 válido.");
                return new UpdateInfo
                {
                    Current = current,
                    Latest = version,
                    Available = latestVersion > currentVersion,
                    AssetUrl = asset,
                    Sha256 = sha,
                    Notes = Text(manifest, "notes", ""),
                    ReleaseUrl = Text(manifest, "release_url", "")
                };
            }
        }

        public async Task InstallAppUpdateAsync(UpdateInfo update)
        {
            if (update == null || !update.Available) throw new InvalidOperationException("A Central já está atualizada.");
            string temp = Path.Combine(Path.GetTempPath(), "ASTHEN-CENTRAL-" + update.Latest + "-setup.exe");
            byte[] bytes = await DownloadVerifiedAsync(update);
            File.WriteAllBytes(temp, bytes);
            AppendLog("Central", "Instalador da versão " + update.Latest + " verificado por SHA-256.");
            Process.Start(new ProcessStartInfo
            {
                FileName = temp,
                Arguments = "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /CLOSEAPPLICATIONS",
                UseShellExecute = false,
                CreateNoWindow = true
            });
            ApplicationExitRequested?.Invoke();
        }

        public event Action ApplicationExitRequested;

        public async Task InstallBotUpdateAsync(UpdateInfo update)
        {
            if (IsLocalRunning) throw new InvalidOperationException("Pare o bot antes de atualizar.");
            if (update == null || !update.Available) throw new InvalidOperationException("O ASTHEN BOT já está atualizado.");
            byte[] zip = await DownloadVerifiedAsync(update);
            string staging = Path.Combine(HomePath, "updates", "bot-" + update.Latest + "-stage");
            if (Directory.Exists(staging)) Directory.Delete(staging, true);
            Directory.CreateDirectory(staging);
            using (MemoryStream memory = new MemoryStream(zip))
            using (ZipArchive archive = new ZipArchive(memory, ZipArchiveMode.Read))
            {
                string root = "ASTHEN-BOT-v" + update.Latest + "/";
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    string full = entry.FullName.Replace('\\', '/');
                    if (!full.StartsWith(root, StringComparison.Ordinal)) continue;
                    string relative = full.Substring(root.Length);
                    if (String.IsNullOrWhiteSpace(relative)) continue;
                    string[] pieces = relative.Split('/');
                    if (pieces.Any(p => p == ".." || p == "." || p.Equals(".env", StringComparison.OrdinalIgnoreCase)
                        || p.Equals("data", StringComparison.OrdinalIgnoreCase) || p.Equals("backups", StringComparison.OrdinalIgnoreCase)
                        || p.Equals("plugins", StringComparison.OrdinalIgnoreCase) || p.Equals("logs", StringComparison.OrdinalIgnoreCase)
                        || p.Equals("node_modules", StringComparison.OrdinalIgnoreCase))) continue;
                    string target = Path.GetFullPath(Path.Combine(staging, relative));
                    if (!target.StartsWith(Path.GetFullPath(staging) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("O ZIP contém um caminho inseguro.");
                    if (full.EndsWith("/")) { Directory.CreateDirectory(target); continue; }
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    using (Stream input = entry.Open())
                    using (FileStream output = File.Create(target)) input.CopyTo(output);
                }
            }
            if (ReadVersion(Path.Combine(staging, "VERSION.txt")) != update.Latest
                || !File.Exists(Path.Combine(staging, "src", "index.js")))
                throw new InvalidDataException("O conteúdo do pacote não corresponde à versão.");
            string bundle = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "resources", "bot");
            File.Copy(Path.Combine(bundle, "node.exe"), Path.Combine(staging, "node.exe"), true);
            CopyDirectory(Path.Combine(bundle, "npm"), Path.Combine(staging, "npm"), true);
            string npmCli = Path.Combine(staging, "npm", "bin", "npm-cli.js");
            ProcessStartInfo npm = new ProcessStartInfo
            {
                FileName = Path.Combine(staging, "node.exe"),
                Arguments = "\"" + npmCli + "\" ci --omit=dev --no-audit --no-fund --no-progress",
                WorkingDirectory = staging,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            Process npmProcess = Process.Start(npm);
            string stdout = await npmProcess.StandardOutput.ReadToEndAsync();
            string stderr = await npmProcess.StandardError.ReadToEndAsync();
            await Task.Run(() => npmProcess.WaitForExit());
            if (npmProcess.ExitCode != 0) throw new InvalidOperationException("Falha ao preparar as dependências: " + (stderr.Length > 0 ? stderr : stdout));

            string current = ReadVersion(Path.Combine(BotPath, "VERSION.txt"));
            string backup = Path.Combine(BotPath, "backups", "updates", "bot-" + current + "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss"));
            Directory.CreateDirectory(Path.GetDirectoryName(backup));
            CopyManagedBot(BotPath, backup, true);
            RemoveManagedBotFiles(BotPath);
            try
            {
                CopyManagedBot(staging, BotPath, false);
                EnsureDefaultEnv();
                Directory.CreateDirectory(Path.Combine(BotPath, "data"));
                Directory.CreateDirectory(Path.Combine(BotPath, "backups"));
                SaveBotLink();
                Directory.Delete(staging, true);
                AppendLog("Central", "ASTHEN BOT atualizado para " + update.Latest + ".");
            }
            catch
            {
                RemoveManagedBotFiles(BotPath);
                CopyManagedBot(backup, BotPath, true);
                throw;
            }
        }

        private async Task<byte[]> DownloadVerifiedAsync(UpdateInfo update)
        {
            byte[] data;
            using (HttpClient downloader = new HttpClient())
            {
                downloader.Timeout = TimeSpan.FromMinutes(4);
                data = await downloader.GetByteArrayAsync(update.AssetUrl);
            }
            using (SHA256 sha = SHA256.Create())
            {
                string actual = BitConverter.ToString(sha.ComputeHash(data)).Replace("-", "").ToLowerInvariant();
                if (actual != update.Sha256) throw new InvalidDataException("SHA-256 não corresponde ao manifesto. Nenhum arquivo foi instalado.");
            }
            return data;
        }

        public bool AutostartEnabled()
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunKey, false))
                return key != null && key.GetValue("ASTHEN Central") != null;
        }

        public void SetAutostart(bool enabled)
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunKey, true) ?? Registry.CurrentUser.CreateSubKey(RunKey))
            {
                if (key == null) throw new InvalidOperationException("Não foi possível acessar a inicialização do Windows.");
                if (enabled)
                {
                    string exe = Process.GetCurrentProcess().MainModule.FileName;
                    key.SetValue("ASTHEN Central", "\"" + exe + "\" --autostart");
                }
                else key.DeleteValue("ASTHEN Central", false);
            }
        }

        public void OpenEnv()
        {
            if (!File.Exists(EnvPath)) EnsureDefaultEnv();
            Process.Start(new ProcessStartInfo { FileName = "notepad.exe", Arguments = "\"" + EnvPath + "\"", UseShellExecute = false });
        }

        public void OpenBotFolder() { OpenFolder(BotPath); }
        public void OpenDataFolder() { OpenFolder(Path.Combine(BotPath, "data")); }
        public void OpenLogFolder() { OpenFolder(LogPath); }
        private static void OpenFolder(string folder)
        {
            Directory.CreateDirectory(folder);
            Process.Start(new ProcessStartInfo { FileName = "explorer.exe", Arguments = "\"" + folder + "\"", UseShellExecute = true });
        }

        public List<string> RecentLogs()
        {
            lock (this)
            {
                string path = Path.Combine(LogPath, "central.log");
                if (!File.Exists(path)) return new List<string>();
                return File.ReadAllLines(path).Reverse().Take(120).ToList();
            }
        }

        private void LoadRecentActivity()
        {
            List<string> recent = RecentLogs();
            if (recent.Count > 0) lastActivity = recent[0];
        }

        private void AppendLog(string source, string message)
        {
            string clean = (message ?? "").Replace("\r", "").Replace("\n", " ");
            if (clean.Length > 1000) clean = clean.Substring(0, 1000);
            string line = DateTime.Now.ToString("HH:mm:ss") + "  " + source + "  " + clean;
            lastActivity = line;
            try
            {
                Directory.CreateDirectory(LogPath);
                string file = Path.Combine(LogPath, "central.log");
                FileInfo info = new FileInfo(file);
                if (info.Exists && info.Length > 4 * 1024 * 1024)
                {
                    string previous = Path.Combine(LogPath, "central.previous.log");
                    if (File.Exists(previous)) File.Delete(previous);
                    File.Move(file, previous);
                }
                File.AppendAllText(file, "[" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "] [" + source + "] " + clean + Environment.NewLine, new UTF8Encoding(false));
            }
            catch { }
            LogReceived?.Invoke(line);
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            try { if (botProcess != null && !botProcess.HasExited) botProcess.Dispose(); } catch { }
            http.Dispose();
        }
    }
}