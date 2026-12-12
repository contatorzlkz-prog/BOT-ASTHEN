using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net.Http;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace AsthenCentral
{
    internal sealed class ModernButton : Button
    {
        public Color FillColor { get; set; } = Color.FromArgb(37, 111, 162);
        public Color HoverColor { get; set; } = Color.FromArgb(48, 132, 187);
        public Color TextColor { get; set; } = Color.White;
        public bool Outline { get; set; }
        private bool hover;

        public ModernButton()
        {
            FlatStyle = FlatStyle.Flat;
            FlatAppearance.BorderSize = 0;
            UseVisualStyleBackColor = false;
            Font = new Font("Segoe UI Semibold", 9.5f);
            ForeColor = Color.White;
            Cursor = Cursors.Hand;
            Height = 38;
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            Color fill = Enabled ? (hover ? HoverColor : FillColor) : Color.FromArgb(35, 49, 62);
            using (GraphicsPath path = Rounded( new Rectangle(0, 0, Width - 1, Height - 1), 7))
            using (SolidBrush brush = new SolidBrush(Outline ? Color.FromArgb(17, 34, 49) : fill))
            using (Pen pen = new Pen(Outline ? Color.FromArgb(57, 83, 105) : fill, 1))
            {
                e.Graphics.FillPath(brush, path);
                if (Outline) e.Graphics.DrawPath(pen, path);
            }
            TextFormatFlags flags = TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis;
            Rectangle textRect = ClientRectangle;
            if (TextAlign == ContentAlignment.MiddleLeft || TextAlign == ContentAlignment.TopLeft || TextAlign == ContentAlignment.BottomLeft)
            {
                textRect.X += 14;
                flags |= TextFormatFlags.Left;
            }
            else if (TextAlign == ContentAlignment.MiddleRight || TextAlign == ContentAlignment.TopRight || TextAlign == ContentAlignment.BottomRight)
            {
                textRect.Width -= 14;
                flags |= TextFormatFlags.Right;
            }
            else flags |= TextFormatFlags.HorizontalCenter;
            TextRenderer.DrawText(e.Graphics, Text, Font, textRect,
                Enabled ? TextColor : Color.FromArgb(128, 148, 164), flags);
        }

        internal static GraphicsPath Rounded(Rectangle rect, int radius)
        {
            int d = radius * 2;
            GraphicsPath path = new GraphicsPath();
            path.AddArc(rect.X, rect.Y, d, d, 180, 90);
            path.AddArc(rect.Right - d, rect.Y, d, d, 270, 90);
            path.AddArc(rect.Right - d, rect.Bottom - d, d, d, 0, 90);
            path.AddArc(rect.X, rect.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }
    }

    internal sealed class SurfacePanel : Panel
    {
        public int Radius { get; set; } = 9;
        public Color SurfaceColor { get; set; } = Color.FromArgb(14, 29, 43);
        public Color EdgeColor { get; set; } = Color.FromArgb(34, 57, 76);
        public SurfacePanel()
        {
            DoubleBuffered = true;
            BackColor = Color.Transparent;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true);
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath p = ModernButton.Rounded(rect, Radius))
            using (SolidBrush b = new SolidBrush(SurfaceColor))
            using (Pen pen = new Pen(EdgeColor))
            {
                e.Graphics.FillPath(b, p);
                e.Graphics.DrawPath(pen, p);
            }
            base.OnPaint(e);
        }
    }

    internal sealed class AvatarView : Control
    {
        public Image Avatar { get; set; }
        public AvatarView()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
            Size = new Size(68, 68);
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle r = new Rectangle(2, 2, Width - 4, Height - 4);
            using (GraphicsPath clip = new GraphicsPath())
            {
                clip.AddEllipse(r);
                e.Graphics.SetClip(clip);
                if (Avatar != null)
                {
                    e.Graphics.DrawImage(Avatar, r);
                }
                else
                {
                    using (SolidBrush b = new SolidBrush(Color.FromArgb(27, 72, 105))) e.Graphics.FillEllipse(b, r);
                    using (Font f = new Font("Segoe UI Semibold", 27f))
                        TextRenderer.DrawText(e.Graphics, "A", f, r, Color.FromArgb(183, 222, 247),
                            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
                }
                e.Graphics.ResetClip();
            }
            using (Pen border = new Pen(Color.FromArgb(69, 132, 176), 2))
                e.Graphics.DrawEllipse(border, r);
        }
    }

    internal static class BrandArt
    {
        public static Bitmap Discord(int size)
        {
            Bitmap b = new Bitmap(size, size);
            using (Graphics g = Graphics.FromImage(b))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);
                Rectangle box = new Rectangle(0, 0, size - 1, size - 1);
                using (GraphicsPath bg = ModernButton.Rounded(box, size / 4))
                using (SolidBrush blue = new SolidBrush(Color.FromArgb(88, 101, 242))) g.FillPath(blue, bg);
                float s = size / 64f;
                g.ScaleTransform(s, s);
                using (SolidBrush white = new SolidBrush(Color.White))
                using (GraphicsPath mark = new GraphicsPath())
                {
                    PointF[] head =
                    {
                        new PointF(14, 17), new PointF(23, 13), new PointF(25, 17),
                        new PointF(39, 17), new PointF(41, 13), new PointF(50, 17),
                        new PointF(56, 42), new PointF(48, 49), new PointF(44, 43),
                        new PointF(20, 43), new PointF(16, 49), new PointF(8, 42)
                    };
                    mark.AddPolygon(head);
                    g.FillPath(white, mark);
                    using (SolidBrush blueEyes = new SolidBrush(Color.FromArgb(88, 101, 242)))
                    {
                        g.FillEllipse(blueEyes, 21, 28, 5, 6);
                        g.FillEllipse(blueEyes, 38, 28, 5, 6);
                    }
                }
            }
            return b;
        }

        public static Bitmap Supabase(int size)
        {
            Bitmap b = new Bitmap(size, size);
            using (Graphics g = Graphics.FromImage(b))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);
                Rectangle box = new Rectangle(0, 0, size - 1, size - 1);
                using (GraphicsPath bg = ModernButton.Rounded(box, size / 4))
                using (SolidBrush dark = new SolidBrush(Color.FromArgb(19, 61, 56))) g.FillPath(dark, bg);
                float s = size / 64f;
                g.ScaleTransform(s, s);
                PointF[] bolt = {
                    new PointF(35, 9), new PointF(18, 35), new PointF(31, 35),
                    new PointF(27, 55), new PointF(48, 28), new PointF(35, 28)
                };
                using (SolidBrush mint = new SolidBrush(Color.FromArgb(62, 207, 142)))
                    g.FillPolygon(mint, bolt);
            }
            return b;
        }

        public static Bitmap Minecraft(string baseDirectory, int size)
        {
            string image = Path.Combine(baseDirectory, "assets", "minecraft-bedrock.gif");
            if (File.Exists(image))
            {
                try
                {
                    using (Image original = Image.FromFile(image))
                    {
                        Bitmap scaled = new Bitmap(size, size);
                        using (Graphics g = Graphics.FromImage(scaled))
                        {
                            g.SmoothingMode = SmoothingMode.HighQuality;
                            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                            g.Clear(Color.Transparent);
                            Rectangle rect = Fit(original.Width, original.Height, size);
                            g.DrawImage(original, rect);
                        }
                        return scaled;
                    }
                }
                catch { }
            }
            Bitmap fallback = new Bitmap(size, size);
            using (Graphics g = Graphics.FromImage(fallback))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);
                float s = size / 64f;
                g.ScaleTransform(s, s);
                using (SolidBrush green = new SolidBrush(Color.FromArgb(94, 151, 75)))
                using (SolidBrush brown = new SolidBrush(Color.FromArgb(133, 100, 69)))
                using (SolidBrush dark = new SolidBrush(Color.FromArgb(68, 95, 64)))
                {
                    PointF[] top = { new PointF(32, 5), new PointF(58, 19), new PointF(32, 34), new PointF(6, 19) };
                    PointF[] left = { new PointF(6, 19), new PointF(32, 34), new PointF(32, 60), new PointF(6, 45) };
                    PointF[] right = { new PointF(32, 34), new PointF(58, 19), new PointF(58, 45), new PointF(32, 60) };
                    g.FillPolygon(green, top); g.FillPolygon(dark, left); g.FillPolygon(brown, right);
                }
            }
            return fallback;
        }

        private static Rectangle Fit(int width, int height, int size)
        {
            float scale = Math.Min((float)size / width, (float)size / height);
            int w = (int)(width * scale), h = (int)(height * scale);
            return new Rectangle((size - w) / 2, (size - h) / 2, w, h);
        }
    }

    public sealed class CentralForm : Form
    {
        private readonly CentralService service;
        private readonly NotifyIcon tray;
        private readonly Panel sidebar = new Panel();
        private readonly Panel main = new Panel();
        private readonly Panel header = new Panel();
        private readonly Panel pageHost = new Panel();
        private readonly Label pageTitle = new Label();
        private readonly Label statusBadge = new Label();
        private readonly Timer refreshTimer = new Timer();
        private readonly AvatarView botAvatar = new AvatarView();
        private readonly Label heroTitle = new Label();
        private readonly Label heroSubtitle = new Label();
        private readonly Label versionValue = new Label();
        private readonly Label discordState = new Label();
        private readonly Label discordDetail = new Label();
        private readonly Label minecraftState = new Label();
        private readonly Label minecraftDetail = new Label();
        private readonly Label supabaseState = new Label();
        private readonly Label supabaseDetail = new Label();
        private readonly Label memoryValue = new Label();
        private readonly Label cpuValue = new Label();
        private readonly Label guildValue = new Label();
        private readonly Label pendingValue = new Label();
        private readonly Label recentValue = new Label();
        private readonly RichTextBox activityBox = new RichTextBox();
        private readonly ModernButton startButton = new ModernButton { Text = "Iniciar", Width = 96, Height = 40 };
        private readonly ModernButton restartButton = new ModernButton { Text = "Reiniciar", Width = 100, Height = 40, FillColor = Color.FromArgb(24, 49, 68), Outline = true };
        private readonly ModernButton stopButton = new ModernButton { Text = "Parar", Width = 80, Height = 40, FillColor = Color.FromArgb(113, 48, 61) };
        private readonly Dictionary<string, ModernButton> nav = new Dictionary<string, ModernButton>();
        private readonly PictureBox discordImage = new PictureBox();
        private readonly PictureBox minecraftImage = new PictureBox();
        private readonly PictureBox supabaseImage = new PictureBox();
        private readonly Label folderPathLabel = new Label();
        private readonly Label toastLabel = new Label();
        private string activePage = "overview";
        private DashboardSnapshot snapshot;
        private UpdateInfo botUpdate;
        private UpdateInfo appUpdate;
        private bool closingForUpdate;
        private bool exiting;
        private bool refreshBusy;
        private Image avatarImage;
        private int toastTimer;

        private static readonly Color Background = Color.FromArgb(8, 18, 29);
        private static readonly Color SidebarColor = Color.FromArgb(9, 22, 34);
        private static readonly Color Surface = Color.FromArgb(14, 30, 44);
        private static readonly Color SurfaceAlt = Color.FromArgb(17, 38, 55);
        private static readonly Color Edge = Color.FromArgb(31, 54, 73);
        private static readonly Color Primary = Color.FromArgb(71, 158, 211);
        private static readonly Color PrimaryText = Color.FromArgb(239, 246, 251);
        private static readonly Color SecondaryText = Color.FromArgb(174, 195, 211);
        private static readonly Color MutedText = Color.FromArgb(139, 163, 182);
        private static readonly Color Success = Color.FromArgb(95, 205, 159);
        private static readonly Color Warning = Color.FromArgb(230, 186, 112);
        private static readonly Color Danger = Color.FromArgb(228, 128, 139);

        public CentralForm(CentralService centralService, bool startHidden)
        {
            service = centralService;
            Text = "ASTHEN Central";
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1120, 690);
            MinimumSize = new Size(960, 590);
            BackColor = Background;
            ForeColor = PrimaryText;
            Font = new Font("Segoe UI", 9.5f);
            FormBorderStyle = FormBorderStyle.Sizable;
            DoubleBuffered = true;
            SetDarkTitleBar();

            BuildShell();
            BuildOverview();
            BuildUpdates();
            BuildActivity();
            BuildSettings();
            ShowPage("overview");

            tray = new NotifyIcon
            {
                Text = "ASTHEN Central",
                Icon = LoadAppIcon(),
                Visible = true,
                ContextMenuStrip = BuildTrayMenu()
            };
            tray.DoubleClick += delegate { RestoreFromTray(); };

            startButton.Click += async delegate { await RunAction(async () => await service.StartBotAsync(), "Bot iniciado."); };
            stopButton.Click += async delegate { await RunAction(async () => await service.StopBotAsync(), "Bot parado."); };
            restartButton.Click += async delegate
            {
                await RunAction(async () =>
                {
                    await service.StopBotAsync();
                    await Task.Delay(900);
                    await service.StartBotAsync();
                }, "Bot reiniciado.");
            };
            service.LogReceived += Service_LogReceived;
            service.ProcessChanged += delegate { SafeRefresh(); };

            refreshTimer.Interval = 3500;
            refreshTimer.Tick += async delegate { await RefreshSnapshot(); };
            refreshTimer.Start();

            Shown += async delegate
            {
                await PrepareApplication();
                if (startHidden)
                {
                    Hide();
                    tray.ShowBalloonTip(1800, "ASTHEN Central", "Central ativa na bandeja.", ToolTipIcon.Info);
                }
                await RefreshSnapshot();
                _ = LoadAvatarAsync();
                _ = CheckAllUpdates(false);
            };
            FormClosing += CentralForm_FormClosing;
            Resize += delegate { if (WindowState == FormWindowState.Minimized) HideToTray(); };
            service.ApplicationExitRequested += delegate
            {
                closingForUpdate = true;
                BeginInvoke(new Action(Close));
            };
        }

        private void BuildShell()
        {
            main.Dock = DockStyle.Fill;
            main.BackColor = Background;
            Controls.Add(main);

            sidebar.Dock = DockStyle.Left;
            sidebar.Width = 196;
            sidebar.BackColor = SidebarColor;
            Controls.Add(sidebar);

            Panel brand = new Panel { Dock = DockStyle.Top, Height = 92, Padding = new Padding(18, 17, 10, 10), BackColor = SidebarColor };
            Label mark = new Label
            {
                Text = "A",
                Font = new Font("Segoe UI Black", 26f),
                ForeColor = Color.FromArgb(183, 222, 247),
                BackColor = Color.FromArgb(22, 61, 90),
                TextAlign = ContentAlignment.MiddleCenter,
                Size = new Size(43, 43),
                Location = new Point(18, 17)
            };
            Label name = new Label { Text = "ASTHEN", Font = new Font("Segoe UI Semibold", 13f), ForeColor = PrimaryText, Location = new Point(70, 19), AutoSize = true };
            Label sub = new Label { Text = "CENTRAL", Font = new Font("Segoe UI", 8f), ForeColor = Primary, Location = new Point(71, 43), AutoSize = true };
            brand.Controls.AddRange(new Control[] { mark, name, sub });
            sidebar.Controls.Add(brand);

            Panel navigation = new Panel { Dock = DockStyle.Top, Height = 232, Padding = new Padding(10, 4, 10, 0), BackColor = SidebarColor };
            sidebar.Controls.Add(navigation);
            AddNav(navigation, "overview", "Visão geral", 0);
            AddNav(navigation, "updates", "Atualizações", 1);
            AddNav(navigation, "activity", "Atividade", 2);
            AddNav(navigation, "settings", "Configurações", 3);

            Panel footer = new Panel { Dock = DockStyle.Bottom, Height = 70, Padding = new Padding(18, 13, 12, 8), BackColor = SidebarColor };
            Label footerTitle = new Label { Text = "ASTHEN Central", Font = new Font("Segoe UI Semibold", 9f), ForeColor = SecondaryText, Dock = DockStyle.Top, Height = 19 };
            Label footerVersion = new Label { Text = "ONYX · BETA  |  v" + CentralService.AppVersion + "  ·  Windows", Font = new Font("Segoe UI", 8f), ForeColor = MutedText, Dock = DockStyle.Top, Height = 18 };
            footer.Controls.Add(footerVersion);
            footer.Controls.Add(footerTitle);
            sidebar.Controls.Add(footer);

            pageHost.Dock = DockStyle.Fill;
            pageHost.Padding = new Padding(22, 18, 22, 18);
            pageHost.BackColor = Background;
            pageHost.AutoScroll = true;
            main.Controls.Add(pageHost);

            header.Dock = DockStyle.Top;
            header.Height = 68;
            header.Padding = new Padding(26, 0, 28, 0);
            header.BackColor = Color.FromArgb(10, 23, 35);
            main.Controls.Add(header);

            pageTitle.Font = new Font("Segoe UI Semibold", 17f);
            pageTitle.ForeColor = PrimaryText;
            pageTitle.AutoSize = true;
            pageTitle.Location = new Point(26, 17);
            header.Controls.Add(pageTitle);

            statusBadge.Font = new Font("Segoe UI Semibold", 8.5f);
            statusBadge.ForeColor = SecondaryText;
            statusBadge.AutoSize = false;
            statusBadge.Size = new Size(114, 26);
            statusBadge.TextAlign = ContentAlignment.MiddleCenter;
            statusBadge.BackColor = Color.FromArgb(28, 47, 63);
            statusBadge.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            header.Controls.Add(statusBadge);
            statusBadge.Location = new Point(header.Width - statusBadge.Width - 22, 20);
            header.Resize += delegate { statusBadge.Location = new Point(header.Width - statusBadge.Width - 22, 20); };

            toastLabel.AutoSize = false;
            toastLabel.Height = 34;
            toastLabel.Width = 360;
            toastLabel.TextAlign = ContentAlignment.MiddleLeft;
            toastLabel.BackColor = Color.FromArgb(23, 52, 73);
            toastLabel.ForeColor = PrimaryText;
            toastLabel.Font = new Font("Segoe UI Semibold", 9f);
            toastLabel.Visible = false;
            toastLabel.Anchor = AnchorStyles.Bottom | AnchorStyles.Right;
            Controls.Add(toastLabel);
            toastLabel.BringToFront();
            Resize += delegate { toastLabel.Location = new Point(Width - toastLabel.Width - 34, Height - toastLabel.Height - 52); };
        }

        private void AddNav(Panel parent, string key, string text, int top)
        {
            ModernButton button = new ModernButton
            {
                Text = text,
                TextAlign = ContentAlignment.MiddleLeft,
                Font = new Font("Segoe UI Semibold", 9.5f),
                FillColor = Color.FromArgb(22, 48, 69),
                HoverColor = Color.FromArgb(23, 48, 67),
                Outline = false,
                Width = 174,
                Height = 43,
                Location = new Point(0, top * 49),
                TextColor = Color.FromArgb(184, 204, 219),
                Tag = key
            };
            button.Click += delegate { ShowPage(key); };
            parent.Controls.Add(button);
            nav[key] = button;
        }

        private void BuildOverview()
        {
            Panel page = new Panel { Name = "overview", Dock = DockStyle.Fill, BackColor = Background, AutoScroll = true };
            pageHost.Controls.Add(page);

            SurfacePanel hero = new SurfacePanel { Location = new Point(0, 0), Size = new Size(900, 140), Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right, SurfaceColor = SurfaceAlt };
            page.Controls.Add(hero);
            botAvatar.Location = new Point(22, 35);
            hero.Controls.Add(botAvatar);

            heroTitle.Text = "ASTHEN BOT";
            heroTitle.Font = new Font("Segoe UI Semibold", 18f);
            heroTitle.ForeColor = PrimaryText;
            heroTitle.Location = new Point(108, 31);
            heroTitle.AutoSize = true;
            hero.Controls.Add(heroTitle);

            heroSubtitle.Text = "Preparando os arquivos locais...";
            heroSubtitle.Font = new Font("Segoe UI", 9.5f);
            heroSubtitle.ForeColor = SecondaryText;
            heroSubtitle.Location = new Point(110, 65);
            heroSubtitle.AutoSize = true;
            hero.Controls.Add(heroSubtitle);

            versionValue.Font = new Font("Segoe UI Semibold", 9f);
            versionValue.ForeColor = Primary;
            versionValue.Location = new Point(110, 92);
            versionValue.AutoSize = true;
            hero.Controls.Add(versionValue);

            hero.Controls.Add(startButton);
            hero.Controls.Add(restartButton);
            hero.Controls.Add(stopButton);
            Action placeHeroButtons = delegate
            {
                stopButton.Location = new Point(hero.Width - stopButton.Width - 20, 49);
                restartButton.Location = new Point(stopButton.Left - restartButton.Width - 9, 49);
                startButton.Location = new Point(restartButton.Left - startButton.Width - 9, 49);
            };
            hero.Resize += delegate { placeHeroButtons(); };
            placeHeroButtons();

            int cardY = 158;
            Panel services = new Panel { Location = new Point(0, cardY), Size = new Size(900, 100), Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right, BackColor = Background };
            page.Controls.Add(services);
            BuildServiceCard(services, 0, "Discord", "Conectando", "Gateway do bot", "discord");
            BuildServiceCard(services, 1, "Minecraft Bedrock", "Bridge offline", "Plugin e catálogo", "minecraft");
            BuildServiceCard(services, 2, "Supabase", "Sem resposta", "Estado compartilhado", "supabase");
            services.Resize += delegate { LayoutServiceCards(services); };
            LayoutServiceCards(services);

            SurfacePanel metrics = new SurfacePanel { Location = new Point(0, 274), Size = new Size(900, 103), Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right, SurfaceColor = Surface };
            page.Controls.Add(metrics);
            AddMetric(metrics, "MEMÓRIA", "—", "MB", 20);
            AddMetric(metrics, "CPU", "—", "%", 228);
            AddMetric(metrics, "SERVIDORES", "—", "", 436);
            AddMetric(metrics, "PEDIDOS", "—", "", 644);
            metrics.Resize += delegate
            {
                for (int i = 0; i < metrics.Controls.Count; i++)
                {
                    Control c = metrics.Controls[i];
                    c.Width = (metrics.Width - 30) / 4;
                    c.Left = 15 + i * ((metrics.Width - 30) / 4);
                }
            };

            folderPathLabel.AutoEllipsis = true;
            folderPathLabel.Text = service.BotPath;
            folderPathLabel.ForeColor = MutedText;
            folderPathLabel.Font = new Font("Segoe UI", 8.5f);
            folderPathLabel.Location = new Point(2, 386);
            folderPathLabel.Size = new Size(900, 22);
            folderPathLabel.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            page.Controls.Add(folderPathLabel);

            Label activityTitle = new Label { Text = "Atividade recente", Font = new Font("Segoe UI Semibold", 12f), ForeColor = PrimaryText, Location = new Point(2, 420), AutoSize = true };
            page.Controls.Add(activityTitle);

            SurfacePanel activity = new SurfacePanel { Location = new Point(0, 450), Size = new Size(900, 126), Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right, SurfaceColor = Surface };
            page.Controls.Add(activity);
            recentValue.Text = "Aguardando atividade.";
            recentValue.Font = new Font("Segoe UI", 9f);
            recentValue.ForeColor = SecondaryText;
            recentValue.Location = new Point(16, 15);
            recentValue.Size = new Size(840, 92);
            recentValue.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            recentValue.AutoEllipsis = true;
            activity.Controls.Add(recentValue);

            Label localHint = new Label { Text = "Controle local · o processo do bot continua independente da janela da Central.", Font = new Font("Segoe UI", 8f), ForeColor = MutedText, Location = new Point(2, 586), AutoSize = true };
            page.Controls.Add(localHint);
            page.Resize += delegate
            {
                hero.Width = Math.Max(600, page.ClientSize.Width - 4);
                services.Width = hero.Width;
                metrics.Width = hero.Width;
                folderPathLabel.Width = hero.Width;
                activity.Width = hero.Width;
                recentValue.Width = activity.Width - 40;
            };
        }

        private void BuildServiceCard(Panel parent, int index, string title, string state, string detail, string kind)
        {
            SurfacePanel card = new SurfacePanel
            {
                Size = new Size(280, 90),
                Location = new Point(index * 292, 0),
                SurfaceColor = Surface,
                Tag = index
            };
            parent.Controls.Add(card);
            PictureBox image = new PictureBox { Size = new Size(42, 42), Location = new Point(14, 23), SizeMode = PictureBoxSizeMode.Zoom, BackColor = Color.Transparent };
            if (kind == "discord") image.Image = BrandArt.Discord(64);
            else if (kind == "supabase") image.Image = BrandArt.Supabase(64);
            else image.Image = BrandArt.Minecraft(AppDomain.CurrentDomain.BaseDirectory, 64);
            card.Controls.Add(image);
            Label titleLabel = new Label { Text = title, Font = new Font("Segoe UI Semibold", 10f), ForeColor = PrimaryText, Location = new Point(68, 18), AutoSize = true };
            Label stateLabel = new Label { Text = state, Font = new Font("Segoe UI Semibold", 9.5f), ForeColor = SecondaryText, Location = new Point(68, 41), AutoSize = true, Tag = kind + "-state" };
            Label detailLabel = new Label { Text = detail, Font = new Font("Segoe UI", 8f), ForeColor = MutedText, Location = new Point(68, 64), AutoSize = true, Tag = kind + "-detail" };
            card.Controls.AddRange(new Control[] { titleLabel, stateLabel, detailLabel });
            if (kind == "discord") { discordImage.Image = image.Image; discordState.Text = state; discordDetail.Text = detail; }
            if (kind == "minecraft") { minecraftImage.Image = image.Image; minecraftState.Text = state; minecraftDetail.Text = detail; }
            if (kind == "supabase") { supabaseImage.Image = image.Image; supabaseState.Text = state; supabaseDetail.Text = detail; }
        }

        private void LayoutServiceCards(Panel panel)
        {
            int gap = 10;
            int width = Math.Max(170, (panel.ClientSize.Width - gap * 2) / 3);
            foreach (Control control in panel.Controls)
            {
                int index = control.Tag is int ? (int)control.Tag : 0;
                control.Left = index * (width + gap);
                control.Width = width;
            }
        }

        private void AddMetric(SurfacePanel parent, string label, string value, string unit, int x)
        {
            Panel cell = new Panel { Width = 195, Height = 74, Location = new Point(x, 14), BackColor = Color.Transparent };
            Label title = new Label { Text = label, Font = new Font("Segoe UI Semibold", 8f), ForeColor = MutedText, Location = new Point(2, 1), AutoSize = true };
            Label number = new Label { Text = value, Font = new Font("Segoe UI Semibold", 23f), ForeColor = PrimaryText, Location = new Point(2, 22), AutoSize = true, Tag = label.ToLowerInvariant() };
            Label suffix = new Label { Text = unit, Font = new Font("Segoe UI", 9f), ForeColor = SecondaryText, Location = new Point(72, 39), AutoSize = true, Tag = "unit-" + label.ToLowerInvariant() };
            cell.Controls.AddRange(new Control[] { title, number, suffix });
            parent.Controls.Add(cell);
        }

        private void BuildUpdates()
        {
            Panel page = new Panel { Name = "updates", Dock = DockStyle.Fill, BackColor = Background, AutoScroll = true, Visible = false };
            pageHost.Controls.Add(page);
            Label intro = new Label { Text = "Atualizações", Font = new Font("Segoe UI Semibold", 19f), ForeColor = PrimaryText, Location = new Point(0, 0), AutoSize = true };
            page.Controls.Add(intro);
            Label sub = new Label { Text = "Versões oficiais verificadas antes de instalar.", Font = new Font("Segoe UI", 9f), ForeColor = SecondaryText, Location = new Point(2, 36), AutoSize = true };
            page.Controls.Add(sub);
            SurfacePanel botCard = BuildUpdateCard(page, "ASTHEN BOT", "Código, Node.js e dependências", 72);
            SurfacePanel appCard = BuildUpdateCard(page, "ASTHEN CENTRAL", "Aplicativo Windows", 286);
            botCard.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            appCard.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            page.Resize += delegate
            {
                botCard.Width = Math.Max(400, (page.ClientSize.Width - 12) / 2);
                appCard.Left = botCard.Right + 12;
                appCard.Width = botCard.Width;
            };
            botCard.Width = appCard.Width = 430;
            appCard.Left = 442;
            AddUpdateContents(botCard, false);
            AddUpdateContents(appCard, true);
            ModernButton check = new ModernButton { Text = "Verificar versões", Width = 140, Height = 40, Location = new Point(0, 510) };
            check.Click += async delegate { await CheckAllUpdates(true); };
            page.Controls.Add(check);
        }

        private SurfacePanel BuildUpdateCard(Panel parent, string title, string detail, int top)
        {
            SurfacePanel card = new SurfacePanel { Location = new Point(0, top), Size = new Size(430, 190), SurfaceColor = Surface };
            parent.Controls.Add(card);
            Label name = new Label { Text = title, Font = new Font("Segoe UI Semibold", 13f), ForeColor = PrimaryText, Location = new Point(18, 16), AutoSize = true };
            Label desc = new Label { Text = detail, Font = new Font("Segoe UI", 8.5f), ForeColor = MutedText, Location = new Point(18, 42), AutoSize = true };
            card.Controls.AddRange(new Control[] { name, desc });
            return card;
        }

        private void AddUpdateContents(SurfacePanel card, bool app)
        {
            Label current = new Label { Name = app ? "app-current" : "bot-current", Text = "Instalada  —", Font = new Font("Segoe UI Semibold", 10f), ForeColor = SecondaryText, Location = new Point(18, 77), AutoSize = true };
            Label latest = new Label { Name = app ? "app-latest" : "bot-latest", Text = "Disponível  —", Font = new Font("Segoe UI Semibold", 10f), ForeColor = Primary, Location = new Point(18, 103), AutoSize = true };
            Label notes = new Label { Name = app ? "app-notes" : "bot-notes", Text = "Clique em verificar para consultar.", Font = new Font("Segoe UI", 8.5f), ForeColor = MutedText, Location = new Point(18, 131), Size = new Size(380, 28), AutoEllipsis = true };
            ModernButton button = new ModernButton { Name = app ? "app-install" : "bot-install", Text = "Atualizar", Location = new Point(18, 158), Width = 120, Height = 28, Enabled = false };
            button.Click += async delegate
            {
                await RunAction(async () =>
                {
                    if (app)
                    {
                        await service.InstallAppUpdateAsync(appUpdate);
                    }
                    else
                    {
                        await service.InstallBotUpdateAsync(botUpdate);
                        ShowToast("ASTHEN BOT atualizado.");
                    }
                }, app ? "Instalador iniciado." : "Bot atualizado.");
            };
            card.Controls.AddRange(new Control[] { current, latest, notes, button });
        }

        private void BuildActivity()
        {
            Panel page = new Panel { Name = "activity", Dock = DockStyle.Fill, BackColor = Background, AutoScroll = true, Visible = false };
            pageHost.Controls.Add(page);
            Label title = new Label { Text = "Atividade", Font = new Font("Segoe UI Semibold", 19f), ForeColor = PrimaryText, Location = new Point(0, 0), AutoSize = true };
            page.Controls.Add(title);
            Label desc = new Label { Text = "Eventos recentes do aplicativo e do processo do bot.", Font = new Font("Segoe UI", 9f), ForeColor = SecondaryText, Location = new Point(2, 37), AutoSize = true };
            page.Controls.Add(desc);
            activityBox.Location = new Point(0, 72);
            activityBox.Size = new Size(900, 490);
            activityBox.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            activityBox.BackColor = Color.FromArgb(11, 25, 38);
            activityBox.ForeColor = Color.FromArgb(200, 215, 226);
            activityBox.BorderStyle = BorderStyle.None;
            activityBox.Font = new Font("Consolas", 9f);
            activityBox.ReadOnly = true;
            activityBox.DetectUrls = false;
            page.Controls.Add(activityBox);
            page.Resize += delegate { activityBox.Width = Math.Max(400, page.ClientSize.Width - 5); };
            ModernButton refresh = new ModernButton { Text = "Abrir pasta de logs", Width = 140, Height = 36, Location = new Point(0, 574), Outline = true };
            refresh.Click += delegate { service.OpenLogFolder(); };
            page.Controls.Add(refresh);
        }

        private void BuildSettings()
        {
            Panel page = new Panel { Name = "settings", Dock = DockStyle.Fill, BackColor = Background, AutoScroll = true, Visible = false };
            pageHost.Controls.Add(page);
            Label title = new Label { Text = "Configurações", Font = new Font("Segoe UI Semibold", 19f), ForeColor = PrimaryText, Location = new Point(0, 0), AutoSize = true };
            page.Controls.Add(title);
            Label desc = new Label { Text = "Pastas, conexões e inicialização.", Font = new Font("Segoe UI", 9f), ForeColor = SecondaryText, Location = new Point(2, 37), AutoSize = true };
            page.Controls.Add(desc);

            SurfacePanel conn = new SurfacePanel { Location = new Point(0, 74), Size = new Size(900, 155), SurfaceColor = Surface, Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right };
            page.Controls.Add(conn);
            Label connTitle = new Label { Text = "Conexões", Font = new Font("Segoe UI Semibold", 12f), ForeColor = PrimaryText, Location = new Point(18, 15), AutoSize = true };
            Label path = new Label { Text = service.EnvPath, Font = new Font("Segoe UI", 8.5f), ForeColor = MutedText, Location = new Point(18, 47), AutoEllipsis = true, Size = new Size(650, 20) };
            ModernButton env = new ModernButton { Text = "Abrir .env", Width = 105, Height = 34, Outline = true, Location = new Point(760, 16), Anchor = AnchorStyles.Top | AnchorStyles.Right };
            env.Click += delegate { service.OpenEnv(); };
            conn.Controls.AddRange(new Control[] { connTitle, path, env });
            AddConnectionRow(conn, "Discord", "Token + Application ID", 78, "discord");
            AddConnectionRow(conn, "Supabase", "URL + chave privada", 105, "supabase");
            AddConnectionRow(conn, "Minecraft Bridge", "Chave local + porta", 132, "bridge");
            conn.Resize += delegate { path.Width = conn.Width - 155; env.Left = conn.Width - 135; };

            SurfacePanel folder = new SurfacePanel { Location = new Point(0, 242), Size = new Size(900, 112), SurfaceColor = Surface, Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right };
            page.Controls.Add(folder);
            Label folderTitle = new Label { Text = "Pasta do bot", Font = new Font("Segoe UI Semibold", 12f), ForeColor = PrimaryText, Location = new Point(18, 14), AutoSize = true };
            Label folderValue = new Label { Text = service.BotPath, Font = new Font("Segoe UI", 8.5f), ForeColor = MutedText, Location = new Point(18, 43), Size = new Size(630, 21), AutoEllipsis = true };
            ModernButton open = new ModernButton { Text = "Abrir pasta", Width = 110, Height = 34, Outline = true, Location = new Point(658, 42), Anchor = AnchorStyles.Top | AnchorStyles.Right };
            ModernButton choose = new ModernButton { Text = "Trocar", Width = 90, Height = 34, Location = new Point(779, 42), Anchor = AnchorStyles.Top | AnchorStyles.Right };
            open.Click += delegate { service.OpenBotFolder(); };
            choose.Click += delegate
            {
                using (FolderBrowserDialog dialog = new FolderBrowserDialog { Description = "Selecione a pasta raiz do ASTHEN BOT", SelectedPath = service.BotPath })
                {
                    if (dialog.ShowDialog(this) == DialogResult.OK)
                    {
                        try { service.SetBotFolder(dialog.SelectedPath); folderValue.Text = service.BotPath; path.Text = service.EnvPath; ShowToast("Pasta vinculada."); }
                        catch (Exception ex) { ShowToast(ex.Message); }
                    }
                }
            };
            folder.Controls.AddRange(new Control[] { folderTitle, folderValue, open, choose });
            folder.Resize += delegate { folderValue.Width = folder.Width - 200; open.Left = folder.Width - 245; choose.Left = folder.Width - 125; };

            SurfacePanel startup = new SurfacePanel { Location = new Point(0, 367), Size = new Size(900, 84), SurfaceColor = Surface, Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right };
            page.Controls.Add(startup);
            Label startTitle = new Label { Text = "Inicialização", Font = new Font("Segoe UI Semibold", 12f), ForeColor = PrimaryText, Location = new Point(18, 12), AutoSize = true };
            CheckBox autostart = new CheckBox { Text = "Iniciar a Central e o bot com o Windows", Checked = service.AutostartEnabled(), AutoSize = true, ForeColor = SecondaryText, BackColor = Color.Transparent, Location = new Point(18, 43), Font = new Font("Segoe UI", 9f) };
            autostart.CheckedChanged += delegate
            {
                try { service.SetAutostart(autostart.Checked); ShowToast(autostart.Checked ? "Inicialização ativada." : "Inicialização desativada."); }
                catch (Exception ex) { ShowToast(ex.Message); autostart.CheckedChanged -= null; }
            };
            startup.Controls.AddRange(new Control[] { startTitle, autostart });
            page.Resize += delegate { conn.Width = folder.Width = startup.Width = Math.Max(400, page.ClientSize.Width - 4); };
        }

        private void AddConnectionRow(Panel parent, string label, string detail, int y, string kind)
        {
            Label name = new Label { Text = label, Font = new Font("Segoe UI Semibold", 9f), ForeColor = PrimaryText, Location = new Point(18, y), AutoSize = true };
            Label sub = new Label { Text = detail, Font = new Font("Segoe UI", 8f), ForeColor = MutedText, Location = new Point(205, y), AutoSize = true };
            Label state = new Label { Name = "connection-" + kind, Text = "Verificando", Font = new Font("Segoe UI Semibold", 8.5f), ForeColor = Warning, Location = new Point(640, y), AutoSize = true };
            parent.Controls.AddRange(new Control[] { name, sub, state });
        }

        private ContextMenuStrip BuildTrayMenu()
        {
            ContextMenuStrip menu = new ContextMenuStrip();
            menu.Items.Add("Abrir ASTHEN Central", null, delegate { RestoreFromTray(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Iniciar bot", null, async delegate { await RunAction(async () => await service.StartBotAsync(), "Bot iniciado."); });
            menu.Items.Add("Parar bot", null, async delegate { await RunAction(async () => await service.StopBotAsync(), "Bot parado."); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Sair", null, async delegate { await ExitApplication(); });
            return menu;
        }

        private async Task PrepareApplication()
        {
            try
            {
                await service.PrepareAsync();
                folderPathLabel.Text = service.BotPath;
                ShowToast("Central pronta.");
            }
            catch (Exception ex) { ShowToast(ex.Message); }
            if (Environment.GetCommandLineArgs().Length > 1 &&
                Array.Exists(Environment.GetCommandLineArgs(), a => a.Equals("--autostart", StringComparison.OrdinalIgnoreCase)))
            {
                try { await service.StartBotAsync(); }
                catch (Exception ex) { ShowToast(ex.Message); }
            }
        }

        private async Task RefreshSnapshot()
        {
            if (refreshBusy || IsDisposed) return;
            refreshBusy = true;
            try
            {
                snapshot = await service.BuildDashboardAsync();
                heroTitle.Text = "ASTHEN BOT";
                heroSubtitle.Text = snapshot.Remote ? "Ativo em outro computador" :
                    snapshot.LocalControl ? (snapshot.DiscordOnline ? "Conectado ao Discord neste computador" : "Processo ativo · aguardando Discord") :
                    snapshot.Online ? "Presença compartilhada ativa" : (Directory.Exists(service.BotPath) ? "Pronto para iniciar neste computador" : "Selecione a pasta do bot");
                versionValue.Text = "ONYX · BETA  ·  BOT " + snapshot.BotVersion + "   ·   " + (snapshot.Remote ? "HOST REMOTO" : (snapshot.LocalControl ? "LOCAL" : "OFFLINE"));
                statusBadge.Text = snapshot.Remote ? "EM OUTRO PC" : (snapshot.DiscordOnline ? "BOT ONLINE" : (snapshot.Online ? "CONECTANDO" : "BOT OFFLINE"));
                statusBadge.BackColor = snapshot.DiscordOnline ? Color.FromArgb(24, 66, 53) : (snapshot.Online ? Color.FromArgb(71, 57, 35) : Color.FromArgb(28, 47, 63));
                statusBadge.ForeColor = snapshot.DiscordOnline ? Success : (snapshot.Online ? Warning : SecondaryText);

                discordState.Text = snapshot.DiscordState;
                discordDetail.Text = snapshot.DiscordDetail;
                minecraftState.Text = snapshot.MinecraftState;
                minecraftDetail.Text = snapshot.MinecraftDetail;
                supabaseState.Text = snapshot.SupabaseState;
                supabaseDetail.Text = snapshot.SupabaseDetail;
                SetServiceLabels("discord", snapshot.DiscordState, snapshot.DiscordDetail, snapshot.DiscordOnline);
                SetServiceLabels("minecraft", snapshot.MinecraftState, snapshot.MinecraftDetail, snapshot.MinecraftOnline);
                SetServiceLabels("supabase", snapshot.SupabaseState, snapshot.SupabaseDetail, snapshot.SupabaseOnline);

                SetMetric("memória", snapshot.MemoryMb, "MB");
                SetMetric("cpu", snapshot.CpuPercent, "%");
                SetMetric("servidores", snapshot.GuildCount, "");
                SetMetric("pedidos", snapshot.PendingCount, "");
                recentValue.Text = snapshot.RecentActivity;
                folderPathLabel.Text = snapshot.FolderPath;

                startButton.Enabled = !snapshot.Online && !service.IsLocalRunning;
                stopButton.Enabled = snapshot.LocalControl;
                restartButton.Enabled = snapshot.LocalControl;
                startButton.Text = "Iniciar";
                stopButton.Text = "Parar";
                UpdateConnectionRows(snapshot);
            }
            catch { }
            finally { refreshBusy = false; }
        }

        private void SetMetric(string name, string value, string unit)
        {
            foreach (Control control in pageHost.Controls)
                FindMetric(control, name, value, unit);
        }

        private void FindMetric(Control parent, string name, string value, string unit)
        {
            foreach (Control c in parent.Controls)
            {
                if (c.Tag is string && (string)c.Tag == name) c.Text = value;
                if (c.Tag is string && (string)c.Tag == "unit-" + name) c.Text = unit;
                if (c.HasChildren) FindMetric(c, name, value, unit);
            }
        }

        private void SetServiceLabels(string kind, string stateText, string detailText, bool online)
        {
            foreach (Control page in pageHost.Controls)
                SetServiceLabelsRecursive(page, kind, stateText, detailText, online);
        }

        private void SetServiceLabelsRecursive(Control parent, string kind, string stateText, string detailText, bool online)
        {
            foreach (Control control in parent.Controls)
            {
                if (control.Tag is string && (string)control.Tag == kind + "-state")
                {
                    control.Text = stateText;
                    control.ForeColor = online ? Success : Warning;
                }
                else if (control.Tag is string && (string)control.Tag == kind + "-detail")
                {
                    control.Text = detailText;
                }
                if (control.HasChildren) SetServiceLabelsRecursive(control, kind, stateText, detailText, online);
            }
        }

        private void UpdateConnectionRows(DashboardSnapshot s)
        {
            SetConnection("discord", s.DiscordOnline ? "Conectado" : "Sem conexão", s.DiscordOnline);
            SetConnection("supabase", s.SupabaseOnline ? "Conectado" : "Sem resposta", s.SupabaseOnline);
            SetConnection("bridge", s.MinecraftOnline ? "Plugin conectado" : (s.MinecraftState == "Bridge ativa" ? "API ativa" : "Aguardando"), s.MinecraftOnline);
        }

        private void SetConnection(string kind, string text, bool ok)
        {
            foreach (Control page in pageHost.Controls)
                SetConnectionRecursive(page, kind, text, ok);
        }

        private void SetConnectionRecursive(Control parent, string kind, string text, bool ok)
        {
            foreach (Control control in parent.Controls)
            {
                if (control.Name == "connection-" + kind)
                {
                    control.Text = text;
                    control.ForeColor = ok ? Success : Warning;
                }
                if (control.HasChildren) SetConnectionRecursive(control, kind, text, ok);
            }
        }

        private void ShowPage(string page)
        {
            activePage = page;
            foreach (Control control in pageHost.Controls)
                control.Visible = control.Name == page;
            pageTitle.Text = page == "overview" ? "Visão geral" :
                page == "updates" ? "Atualizações" :
                page == "activity" ? "Atividade" : "Configurações";
            foreach (KeyValuePair<string, ModernButton> item in nav)
            {
                bool selected = item.Key == page;
                item.Value.FillColor = selected ? Color.FromArgb(22, 54, 78) : SidebarColor;
                item.Value.TextColor = selected ? PrimaryText : SecondaryText;
                item.Value.Invalidate();
            }
            if (page == "activity") LoadActivity();
        }

        private async Task CheckAllUpdates(bool showResult)
        {
            try
            {
                botUpdate = await service.CheckUpdateAsync(false);
                appUpdate = await service.CheckUpdateAsync(true);
                UpdateCard("bot", botUpdate);
                UpdateCard("app", appUpdate);
                if (showResult) ShowToast("Versões verificadas.");
            }
            catch (Exception ex)
            {
                if (showResult) ShowToast("Não foi possível verificar: " + ex.Message);
            }
        }

        private void UpdateCard(string kind, UpdateInfo update)
        {
            foreach (Control root in pageHost.Controls)
                UpdateCardRecursive(root, kind, update);
        }

        private void UpdateCardRecursive(Control root, string kind, UpdateInfo update)
        {
            foreach (Control c in root.Controls)
            {
                if (c.Name == kind + "-current") c.Text = "Instalada   v" + update.Current;
                else if (c.Name == kind + "-latest") c.Text = "Disponível   v" + update.Latest;
                else if (c.Name == kind + "-notes") c.Text = String.IsNullOrWhiteSpace(update.Notes) ? (update.Available ? "Nova versão pronta para instalar." : "Tudo atualizado.") : update.Notes;
                else if (c.Name == kind + "-install")
                {
                    c.Enabled = update.Available && (kind != "bot" || (!service.IsLocalRunning && (snapshot == null || !snapshot.Remote)));
                    c.Text = update.Available ? (kind == "bot" ? "Atualizar bot" : "Atualizar Central") : "Atualizado";
                }
                if (c.HasChildren) UpdateCardRecursive(c, kind, update);
            }
        }

        private async Task LoadAvatarAsync()
        {
            try
            {
                string url = await service.FetchBotAvatarUrlAsync();
                if (String.IsNullOrWhiteSpace(url)) return;
                using (HttpClient client = new HttpClient())
                using (Stream stream = await client.GetStreamAsync(url))
                using (Image image = Image.FromStream(stream))
                {
                    Image copy = new Bitmap(image);
                    if (IsDisposed) { copy.Dispose(); return; }
                    if (InvokeRequired) BeginInvoke(new Action(() => SetAvatar(copy)));
                    else SetAvatar(copy);
                }
            }
            catch { }
        }

        private void SetAvatar(Image image)
        {
            Image old = avatarImage;
            avatarImage = image;
            botAvatar.Avatar = image;
            botAvatar.Invalidate();
            if (old != null) old.Dispose();
        }

        private void LoadActivity()
        {
            List<string> logs = service.RecentLogs();
            activityBox.Lines = logs.ToArray();
            activityBox.SelectionStart = activityBox.TextLength;
            activityBox.ScrollToCaret();
        }

        private async Task RunAction(Func<Task> action, string success)
        {
            SetBusy(true);
            try
            {
                await action();
                ShowToast(success);
                await RefreshSnapshot();
                LoadActivity();
            }
            catch (Exception ex)
            {
                ShowToast(ex.Message);
            }
            finally { SetBusy(false); }
        }

        private void SetBusy(bool busy)
        {
            startButton.Enabled = !busy && snapshot != null && !snapshot.Online;
            stopButton.Enabled = !busy && snapshot != null && snapshot.LocalControl;
            restartButton.Enabled = !busy && snapshot != null && snapshot.LocalControl;
            Cursor = busy ? Cursors.WaitCursor : Cursors.Default;
        }

        private void Service_LogReceived(string line)
        {
            if (IsDisposed) return;
            if (InvokeRequired) BeginInvoke(new Action(() => Service_LogReceived(line)));
            else
            {
                recentValue.Text = line;
                if (activePage == "activity")
                {
                    activityBox.AppendText(line + Environment.NewLine);
                    if (activityBox.Lines.Length > 120) LoadActivity();
                }
            }
        }

        private void SafeRefresh()
        {
            if (IsDisposed || !IsHandleCreated) return;
            if (InvokeRequired) BeginInvoke(new Action(async () => await RefreshSnapshot()));
            else _ = RefreshSnapshot();
        }

        private void ShowToast(string message)
        {
            if (IsDisposed) return;
            if (InvokeRequired) { BeginInvoke(new Action(() => ShowToast(message))); return; }
            toastLabel.Text = "  " + message;
            toastLabel.Visible = true;
            toastLabel.BringToFront();
            toastTimer++;
            int current = toastTimer;
            Task.Delay(4000).ContinueWith(_ =>
            {
                if (IsDisposed || current != toastTimer) return;
                try { BeginInvoke(new Action(() => toastLabel.Visible = false)); } catch { }
            });
        }

        private async Task ExitApplication()
        {
            if (exiting) return;
            exiting = true;
            refreshTimer.Stop();
            try { if (service.IsLocalRunning) await service.StopBotAsync(); } catch { }
            tray.Visible = false;
            service.Dispose();
            Application.Exit();
        }

        private void CentralForm_FormClosing(object sender, FormClosingEventArgs e)
        {
            if (!exiting && !closingForUpdate && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                HideToTray();
            }
        }

        private void HideToTray()
        {
            Hide();
            tray.ShowBalloonTip(1400, "ASTHEN Central", "O aplicativo continua na bandeja.", ToolTipIcon.Info);
        }

        private void RestoreFromTray()
        {
            Show();
            WindowState = FormWindowState.Normal;
            Activate();
        }

        private void LoadAvatarPlaceholder()
        {
            botAvatar.Invalidate();
        }

        private static Icon LoadAppIcon()
        {
            try { return Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? SystemIcons.Application; }
            catch { return SystemIcons.Application; }
        }

        private void SetDarkTitleBar()
        {
            try
            {
                int value = 1;
                DwmSetWindowAttribute(Handle, 20, ref value, sizeof(int));
            }
            catch { }
        }

        [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
    }
}