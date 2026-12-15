using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Diagnostics;
using System.Web.Script.Serialization;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Media.Animation;
using System.Windows.Shapes;
using Path = System.IO.Path;
using System.Windows.Interop;
using System.Windows.Input;
using System.Windows.Threading;
using Forms = System.Windows.Forms;

namespace AsthenCentral
{
    public sealed class LogEntry
    {
        public string Time { get; set; }
        public string Level { get; set; }
        public string Source { get; set; }
        public string Message { get; set; }
        public Brush LevelBrush { get; set; }
        public Brush LevelBack { get; set; }
    }

    public partial class MainWindow : Window
    {
        private readonly CentralService service;
        private readonly DispatcherTimer refreshTimer;
        private readonly DispatcherTimer updateTimer;
        private readonly Forms.NotifyIcon tray;
        private Window trayMenuWindow;
        private readonly ObservableCollection<LogEntry> activityItems = new ObservableCollection<LogEntry>();
        private string lastLogKey = "";
        private DateTime lastLogAt = DateTime.MinValue;
        private readonly Queue<double> cpuSamples = new Queue<double>();
        private readonly Queue<double> memorySamples = new Queue<double>();
        private DashboardSnapshot snapshot;
        private UpdateInfo botUpdate;
        private UpdateInfo appUpdate;
        private bool startHidden;
        private bool allowClose;
        private bool suppressAutostart;
        private bool refreshBusy;
        private bool actionBusy;
        private Process serverProcess;
        private DateTime? serverStartedAt;
        private string serverConfigPath;
        private bool toastVisible;
        private string activePage = "overview";
        private readonly Brush successBrush = new SolidColorBrush(Color.FromRgb(72, 211, 160));
        private readonly Brush warningBrush = new SolidColorBrush(Color.FromRgb(232, 185, 111));
        private readonly Brush dangerBrush = new SolidColorBrush(Color.FromRgb(240, 120, 134));
        private readonly Brush dimBrush = new SolidColorBrush(Color.FromRgb(130, 153, 170));

        public MainWindow(bool hidden)
        {
            InitializeComponent();
            startHidden = hidden;
            service = new CentralService();
            AppVersionText.Text = "v" + CentralService.AppVersion + "  ·  Windows";

            ActivityList.ItemsSource = activityItems;
            service.LogReceived += Service_LogReceived;
            service.ProcessChanged += Service_ProcessChanged;
            service.ApplicationExitRequested += delegate
            {
                Dispatcher.BeginInvoke(new Action(() =>
                {
                    allowClose = true;
                    try { trayMenuWindow?.Close(); } catch { }
                    tray.Visible = false;
                    tray.Dispose();
                    service.Dispose();
                    Close();
                }));
            };

            refreshTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(4) };
            refreshTimer.Tick += async delegate { await RefreshSnapshot(); };
            updateTimer = new DispatcherTimer { Interval = TimeSpan.FromMinutes(5) };
            updateTimer.Tick += async delegate { await CheckAllUpdates(false); };

            tray = CreateTrayIcon();
            Closing += MainWindow_Closing;
            StateChanged += MainWindow_StateChanged;
            Loaded += MainWindow_Loaded;

            CpuChart.SizeChanged += delegate { DrawAllCharts(); };
            MemoryChart.SizeChanged += delegate { DrawAllCharts(); };
            CpuLargeChart.SizeChanged += delegate { DrawAllCharts(); };
            MemoryLargeChart.SizeChanged += delegate { DrawAllCharts(); };

            serverConfigPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "br.com.asthen.central", "server-config.json");
            LoadServerConfig();
            ShowPage("overview");
        }

        private async void MainWindow_Loaded(object sender, RoutedEventArgs e)
        {
            Rect workArea = SystemParameters.WorkArea;
            Width = Math.Max(900, Math.Min(1440, workArea.Width * 0.94));
            Height = Math.Max(580, Math.Min(900, workArea.Height * 0.94));
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            try
            {
                await service.PrepareAsync();
                AppendActivity("CENTRAL ASTHEN pronto.");
            }
            catch (Exception error)
            {
                ShowToast(error.Message);
            }

            suppressAutostart = true;
            AutostartCheckBox.IsChecked = service.AutostartEnabled();
            suppressAutostart = false;
            UpdateSettingsPaths();

            refreshTimer.Start();
            updateTimer.Start();

            if (startHidden)
            {
                Hide();
                tray.ShowBalloonTip(1600, "CENTRAL ASTHEN", "CENTRAL ASTHEN ativo na bandeja.", Forms.ToolTipIcon.Info);
                try { await service.StartBotAsync(); }
                catch (Exception error) { ShowToast(error.Message); }
            }

            await RefreshSnapshot();
            LoadActivity();
            _ = CheckAllUpdates(false);
        }

        private Forms.NotifyIcon CreateTrayIcon()
        {
            Forms.NotifyIcon icon = new Forms.NotifyIcon
            {
                Text = "CENTRAL ASTHEN",
                Visible = true
            };
            try { icon.Icon = System.Drawing.Icon.ExtractAssociatedIcon(Forms.Application.ExecutablePath) ?? System.Drawing.SystemIcons.Application; }
            catch { icon.Icon = System.Drawing.SystemIcons.Application; }
            icon.MouseClick += delegate(object sender, Forms.MouseEventArgs e)
            {
                if (e.Button == Forms.MouseButtons.Right) ShowTrayMenu();
            };
            icon.DoubleClick += delegate { RestoreFromTray(); };
            return icon;
        }

        private void ShowTrayMenu()
        {
            try
            {
                if (trayMenuWindow != null)
                {
                    if (trayMenuWindow.IsVisible) { trayMenuWindow.Close(); return; }
                    trayMenuWindow.Close();
                }

                Window menu = new Window
                {
                    Width = 252,
                    SizeToContent = SizeToContent.Height,
                    WindowStyle = WindowStyle.None,
                    ResizeMode = ResizeMode.NoResize,
                    AllowsTransparency = true,
                    Background = Brushes.Transparent,
                    ShowInTaskbar = false,
                    ShowActivated = true,
                    Topmost = true
                };

                Border frame = new Border
                {
                    Background = new LinearGradientBrush(Color.FromArgb(244, 20, 62, 98), Color.FromArgb(246, 7, 27, 48), 42),
                    BorderBrush = new SolidColorBrush(Color.FromArgb(190, 100, 181, 232)),
                    BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(13),
                    Padding = new Thickness(11),
                    Effect = new System.Windows.Media.Effects.DropShadowEffect
                    {
                        Color = Color.FromRgb(0, 0, 0),
                        BlurRadius = 22,
                        ShadowDepth = 5,
                        Opacity = 0.42
                    }
                };

                StackPanel stack = new StackPanel();
                Grid header = new Grid { Margin = new Thickness(3, 2, 3, 10) };
                header.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(31) });
                header.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
                Border mark = new Border
                {
                    Width = 27, Height = 27, CornerRadius = new CornerRadius(7),
                    Background = new SolidColorBrush(Color.FromRgb(28, 88, 130)),
                    Child = new TextBlock
                    {
                        Text = "A", FontSize = 18, FontWeight = FontWeights.Bold,
                        Foreground = new SolidColorBrush(Color.FromRgb(226, 242, 252)),
                        HorizontalAlignment = HorizontalAlignment.Center,
                        VerticalAlignment = VerticalAlignment.Center
                    }
                };
                header.Children.Add(mark);
                StackPanel identity = new StackPanel { Margin = new Thickness(8, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
                identity.Children.Add(new TextBlock { Text = "CENTRAL ASTHEN", FontSize = 11, FontWeight = FontWeights.Bold, Foreground = Brushes.White });
                identity.Children.Add(new TextBlock { Text = snapshot != null && snapshot.DiscordOnline ? "Bot conectado" : "Gerenciador do bot", FontSize = 9, Foreground = new SolidColorBrush(Color.FromRgb(160, 202, 231)), Margin = new Thickness(0, 2, 0, 0) });
                Grid.SetColumn(identity, 1);
                header.Children.Add(identity);
                stack.Children.Add(header);

                stack.Children.Add(CreateTrayMenuItem("Abrir CENTRAL ASTHEN", "▣", () =>
                {
                    menu.Close();
                    RestoreFromTray();
                    return Task.CompletedTask;
                }, true));

                if (service.IsLocalRunning)
                {
                    stack.Children.Add(CreateTrayMenuItem("Reiniciar bot", "↻", async () =>
                    {
                        menu.Close();
                        await RunUiAction(async () =>
                        {
                            await service.StopBotAsync();
                            await Task.Delay(700);
                            await service.StartBotAsync();
                        }, "Bot reiniciado.");
                    }, false));
                    stack.Children.Add(CreateTrayMenuItem("Parar bot", "■", async () =>
                    {
                        menu.Close();
                        await RunUiAction(() => service.StopBotAsync(), "Bot parado.");
                    }, false));
                }
                else
                {
                    stack.Children.Add(CreateTrayMenuItem("Iniciar bot", "▶", async () =>
                    {
                        menu.Close();
                        await RunUiAction(() => service.StartBotAsync(), "Bot iniciado.");
                    }, false));
                }

                stack.Children.Add(new Border
                {
                    Height = 1,
                    Background = new SolidColorBrush(Color.FromArgb(75, 147, 193, 226)),
                    Margin = new Thickness(2, 7, 2, 7)
                });
                stack.Children.Add(CreateTrayMenuItem("Sair", "×", async () =>
                {
                    menu.Close();
                    await ExitApplicationAsync();
                }, false, true));

                frame.Child = stack;
                menu.Content = frame;
                menu.SourceInitialized += delegate { EnableTrayBackdrop(menu); };
                menu.Deactivated += delegate
                {
                    menu.Dispatcher.BeginInvoke(new Action(() =>
                    {
                        if (menu.IsVisible && !menu.IsActive) menu.Close();
                    }), DispatcherPriority.Background);
                };
                menu.Closed += delegate
                {
                    if (ReferenceEquals(trayMenuWindow, menu)) trayMenuWindow = null;
                };

                System.Drawing.Point cursor = Forms.Cursor.Position;
                Forms.Screen screen = Forms.Screen.FromPoint(cursor);
                double left = cursor.X - 242;
                double top = cursor.Y - 186;
                left = Math.Max(screen.WorkingArea.Left + 8, Math.Min(left, screen.WorkingArea.Right - 260));
                top = Math.Max(screen.WorkingArea.Top + 8, Math.Min(top, screen.WorkingArea.Bottom - 235));
                menu.Left = left;
                menu.Top = top;
                trayMenuWindow = menu;
                menu.Show();
                menu.Activate();
            }
            catch (Exception error)
            {
                AppendActivity("Falha ao abrir o menu da bandeja: " + error.Message);
            }
        }

        private Border CreateTrayMenuItem(string title, string glyph, Func<Task> action, bool prominent, bool danger = false)
        {
            Border item = new Border
            {
                Background = prominent
                    ? (Brush)new LinearGradientBrush(Color.FromRgb(49, 129, 184), Color.FromRgb(30, 87, 137), 0)
                    : new SolidColorBrush(Color.FromArgb(20, 160, 205, 239)),
                BorderBrush = new SolidColorBrush(Color.FromArgb(prominent ? (byte)110 : (byte)45, 142, 202, 242)),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(7),
                Padding = new Thickness(10, 8, 10, 8),
                Margin = new Thickness(0, 2, 0, 2),
                Cursor = Cursors.Hand
            };
            Grid content = new Grid();
            content.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(24) });
            content.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            content.Children.Add(new TextBlock
            {
                Text = glyph, FontSize = 14, FontWeight = FontWeights.SemiBold,
                Foreground = danger ? new SolidColorBrush(Color.FromRgb(255, 152, 158)) : new SolidColorBrush(Color.FromRgb(166, 214, 245)),
                VerticalAlignment = VerticalAlignment.Center,
                HorizontalAlignment = HorizontalAlignment.Center
            });
            TextBlock label = new TextBlock
            {
                Text = title, FontSize = 11,
                FontWeight = prominent ? FontWeights.SemiBold : FontWeights.Normal,
                Foreground = Brushes.White, VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(7, 0, 0, 0)
            };
            Grid.SetColumn(label, 1);
            content.Children.Add(label);
            item.Child = content;
            item.MouseEnter += delegate { item.Background = new SolidColorBrush(Color.FromArgb(115, 75, 151, 205)); };
            item.MouseLeave += delegate
            {
                item.Background = prominent
                    ? (Brush)new LinearGradientBrush(Color.FromRgb(49, 129, 184), Color.FromRgb(30, 87, 137), 0)
                    : new SolidColorBrush(Color.FromArgb(20, 160, 205, 239));
            };
            item.MouseLeftButtonUp += async delegate { await action(); };
            return item;
        }

        private static void EnableTrayBackdrop(Window window)
        {
            try
            {
                DWM_BLURBEHIND blur = new DWM_BLURBEHIND
                {
                    dwFlags = 0x1, fEnable = true, hRgnBlur = IntPtr.Zero, fTransitionOnMaximized = false
                };
                DwmEnableBlurBehindWindow(new WindowInteropHelper(window).Handle, ref blur);
            }
            catch { }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct DWM_BLURBEHIND
        {
            public uint dwFlags;
            [MarshalAs(UnmanagedType.Bool)] public bool fEnable;
            public IntPtr hRgnBlur;
            [MarshalAs(UnmanagedType.Bool)] public bool fTransitionOnMaximized;
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmEnableBlurBehindWindow(IntPtr hwnd, ref DWM_BLURBEHIND blur);

        private void TitleBar_MouseLeftButtonDown(object sender, MouseButtonEventArgs e)
        {
            if (e.ChangedButton != MouseButton.Left) return;
            if (e.ClickCount == 2) { ToggleMaximize(); return; }
            try { DragMove(); } catch { }
        }

        private void MinimizeWindow_Click(object sender, RoutedEventArgs e)
        {
            WindowState = WindowState.Minimized;
        }

        private void MaximizeWindow_Click(object sender, RoutedEventArgs e)
        {
            ToggleMaximize();
        }

        private void ToggleMaximize()
        {
            WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
            MaximizeButton.Content = WindowState == WindowState.Maximized ? "❐" : "□";
            MaximizeButton.ToolTip = WindowState == WindowState.Maximized ? "Restaurar" : "Maximizar";
        }

        private void CloseWindow_Click(object sender, RoutedEventArgs e)
        {
            Close();
        }

        private void RestoreFromTray()
        {
            try { trayMenuWindow?.Close(); } catch { }
            Show();
            WindowState = WindowState.Normal;
            Activate();
        }

        private void MainWindow_StateChanged(object sender, EventArgs e)
        {
            MaximizeButton.Content = WindowState == WindowState.Maximized ? "❐" : "□";
            MaximizeButton.ToolTip = WindowState == WindowState.Maximized ? "Restaurar" : "Maximizar";
            if (WindowState == WindowState.Minimized) HideToTray();
        }

        private void MainWindow_Closing(object sender, CancelEventArgs e)
        {
            if (allowClose) return;
            e.Cancel = true;
            HideToTray();
        }

        private void HideToTray()
        {
            Hide();
            tray.ShowBalloonTip(1000, "CENTRAL ASTHEN", "CENTRAL ASTHEN continua na bandeja.", Forms.ToolTipIcon.Info);
        }

        private async Task ExitApplicationAsync()
        {
            if (allowClose) return;
            allowClose = true;
            try { trayMenuWindow?.Close(); } catch { }
            refreshTimer.Stop();
            updateTimer.Stop();
            if (service.IsLocalRunning)
            {
                try { await service.StopBotAsync(); }
                catch (Exception error) { AppendActivity("Falha ao encerrar o bot: " + error.Message); }
            }
            tray.Visible = false;
            tray.Dispose();
            service.Dispose();
            Close();
            System.Windows.Application.Current.Shutdown();
        }

        private void Navigation_Click(object sender, RoutedEventArgs e)
        {
            Button button = sender as Button;
            if (button == null) return;
            ShowPage(Convert.ToString(button.Tag, CultureInfo.InvariantCulture));
        }

        private void ShowPage(string page)
        {
            activePage = page;
            OverviewPage.Visibility = page == "overview" ? Visibility.Visible : Visibility.Collapsed;
            OrdersPage.Visibility = page == "orders" ? Visibility.Visible : Visibility.Collapsed;
            TicketsPage.Visibility = page == "tickets" ? Visibility.Visible : Visibility.Collapsed;
            PerformancePage.Visibility = page == "performance" ? Visibility.Visible : Visibility.Collapsed;
            ActivityPage.Visibility = page == "activity" ? Visibility.Visible : Visibility.Collapsed;
            SettingsPage.Visibility = page == "settings" ? Visibility.Visible : Visibility.Collapsed;
            UpdatesPage.Visibility = page == "updates" ? Visibility.Visible : Visibility.Collapsed;
            ServerPage.Visibility = page == "server" ? Visibility.Visible : Visibility.Collapsed;

            PageHeading.Text = page == "overview" ? "Visão geral" :
                page == "orders" ? "Pedidos" :
                page == "tickets" ? "Tickets" :
                page == "performance" ? "Desempenho" :
                page == "activity" ? "Atividade" :
                page == "settings" ? "Configurações" : page == "server" ? "Servidor Minecraft" : "Atualizações";

            Button[] navButtons = { NavOverview };
            foreach (Button nav in FindVisualChildren<Button>(this).Where(b => b.Tag is string && new[] { "overview", "orders", "tickets", "performance", "activity", "settings", "updates", "server" }.Contains((string)b.Tag)))
            {
                bool selected = String.Equals(Convert.ToString(nav.Tag), page, StringComparison.Ordinal);
                nav.Background = selected ? new SolidColorBrush(Color.FromRgb(27, 58, 80)) : Brushes.Transparent;
                nav.Foreground = selected ? (Brush)FindResource("TextMainBrush") : (Brush)FindResource("TextSoftBrush");
                foreach (System.Windows.Shapes.Path pathIcon in FindVisualChildren<System.Windows.Shapes.Path>(nav))
                    pathIcon.Stroke = selected ? (Brush)FindResource("AccentBrush") : (Brush)FindResource("TextDimBrush");
            }
            FrameworkElement active = page == "overview" ? (FrameworkElement)OverviewPage :
                page == "orders" ? OrdersPage :
                page == "tickets" ? TicketsPage :
                page == "performance" ? PerformancePage :
                page == "activity" ? ActivityPage :
                page == "server" ? ServerPage : page == "settings" ? SettingsPage : UpdatesPage;
            active.Opacity = 0.72;
            active.RenderTransform = new TranslateTransform(0, 7);
            DoubleAnimation fade = new DoubleAnimation(0.72, 1, TimeSpan.FromMilliseconds(190));
            fade.EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut };
            active.BeginAnimation(UIElement.OpacityProperty, fade);
            DoubleAnimation slide = new DoubleAnimation(7, 0, TimeSpan.FromMilliseconds(190));
            slide.EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut };
            active.RenderTransform.BeginAnimation(TranslateTransform.YProperty, slide);
            MainScroll.ScrollToTop();
            if (page == "activity") LoadActivity();
            if (page == "orders" || page == "tickets") _ = RefreshSnapshot();
        }

        private static IEnumerable<T> FindVisualChildren<T>(DependencyObject parent) where T : DependencyObject
        {
            if (parent == null) yield break;
            int count = VisualTreeHelper.GetChildrenCount(parent);
            for (int i = 0; i < count; i++)
            {
                DependencyObject child = VisualTreeHelper.GetChild(parent, i);
                T typed = child as T;
                if (typed != null) yield return typed;
                foreach (T descendant in FindVisualChildren<T>(child)) yield return descendant;
            }
        }

        private async Task RefreshSnapshot()
        {
            if (refreshBusy || IsLoaded == false || IsClosing()) return;
            refreshBusy = true;
            try
            {
                DashboardSnapshot next = await service.BuildDashboardAsync();
                if (next == null) return;
                snapshot = next;
                ApplySnapshot(next);
            }
            catch (Exception error)
            {
                HeaderStatus.Text = "SEM ATUALIZAÇÃO";
                UpdatedText.Text = "Falha ao consultar";
                AppendActivity("Não foi possível atualizar o estado: " + error.Message);
            }
            finally
            {
                refreshBusy = false;
            }
        }

        private bool IsClosing()
        {
            return allowClose || !IsLoaded;
        }

        private void ApplySnapshot(DashboardSnapshot data)
        {
            bool active = data.DiscordOnline;
            bool connected = data.Online;
            string badge = active ? "BOT ONLINE" : (connected ? "CONECTANDO" : "BOT OFFLINE");
            HeaderStatus.Text = badge;
            HostSourceLabel.Text = data.Remote ? "HOST REMOTO" : (data.LocalControl ? "HOST LOCAL" : "LOCAL");
            UpdatedText.Text = "Atualizado " + DateTime.Now.ToString("HH:mm:ss");
            HeroState.Text = "Bot · " + (data.Remote
                ? (active ? "Conectado em outro computador" : "Processo remoto ativo · Discord conectando")
                : data.LocalControl
                    ? (active ? "Conectado ao Discord neste computador" : "Processo ativo · aguardando Discord")
                    : (active ? "Conectado ao Discord" : "Pronto para iniciar"));
            BotVersionLabel.Text = "v" + (String.IsNullOrWhiteSpace(data.BotVersion) ? "—" : data.BotVersion);
            HostBadge.Background = active ? new SolidColorBrush(Color.FromRgb(25, 76, 61)) :
                connected ? new SolidColorBrush(Color.FromRgb(77, 61, 35)) :
                new SolidColorBrush(Color.FromRgb(41, 57, 72));
            HeaderDot.Fill = active ? successBrush : (connected ? warningBrush : dangerBrush);

            SetService(DiscordState, DiscordDot, data.DiscordState, data.DiscordOnline);
            SetService(MinecraftState, MinecraftDot, data.MinecraftState, data.MinecraftOnline);
            SetService(SupabaseState, SupabaseDot, data.SupabaseState, data.SupabaseOnline);
            if (ServerBridgeState != null) ServerBridgeState.Text = data.MinecraftState;
            if (ServerBridgeDetail != null) ServerBridgeDetail.Text =
                "Kits recebidos " + data.ReceivedKits + " · à venda " + data.SaleableKits;
            DiscordDetail.Text = data.DiscordDetail;
            MinecraftDetail.Text = data.MinecraftDetail;
            SupabaseDetail.Text = data.SupabaseDetail;
            UpdateServerState();

            CpuValue.Text = data.CpuPercent + "%";
            MemoryValue.Text = data.MemoryMb + " MB";
            CpuLargeValue.Text = data.CpuPercent + "%";
            MemoryLargeValue.Text = data.MemoryMb + " MB";
            bool hasProcessMetrics = !String.IsNullOrWhiteSpace(data.CpuPercent) && data.CpuPercent != "—";
            CpuChartEmptyText.Visibility = hasProcessMetrics ? Visibility.Collapsed : Visibility.Visible;
            MemoryChartEmptyText.Visibility = hasProcessMetrics ? Visibility.Collapsed : Visibility.Visible;
            ServerCountLarge.Text = data.GuildCount;
            DeliveryPendingLarge.Text = data.PendingCount;
            SaleableKitsLarge.Text = data.SaleableKits;

            TicketsOpenValue.Text = data.TicketsOpen.ToString(CultureInfo.InvariantCulture);
            OrdersPendingValue.Text = data.OrdersPending.ToString(CultureInfo.InvariantCulture);
            SupportOpenValue.Text = data.SupportOpen.ToString(CultureInfo.InvariantCulture);
            TicketsTodayValue.Text = data.TicketsToday.ToString(CultureInfo.InvariantCulture);
            TicketsPageOpen.Text = data.TicketsOpen.ToString(CultureInfo.InvariantCulture);
            TicketsPageSupport.Text = data.SupportOpen.ToString(CultureInfo.InvariantCulture);
            TicketsPageShop.Text = data.ShopOpen.ToString(CultureInfo.InvariantCulture);
            OrdersCount.Text = data.ShopOpen.ToString(CultureInfo.InvariantCulture);

            List<TicketSummary> pendingOrders = data.RecentTickets
                .Where(t => t.Type == "shop" && t.OrderStatus == "pending")
                .OrderByDescending(t => t.CreatedAt)
                .ToList();
            List<TicketSummary> openOrders = data.RecentTickets
                .Where(t => t.Type == "shop")
                .OrderByDescending(t => t.UpdatedAt)
                .ToList();
            List<TicketSummary> allTickets = data.RecentTickets
                .OrderByDescending(t => t.UpdatedAt)
                .ToList();

            foreach (TicketSummary ticket in allTickets)
            {
                ticket.ActionsAvailable = data.LocalControl && data.DiscordOnline;
            }
            OverviewOrders.ItemsSource = pendingOrders.Take(4).ToList();
            OrdersList.ItemsSource = openOrders;
            TicketsList.ItemsSource = allTickets;
            OverviewEmpty.Visibility = pendingOrders.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
            OrdersEmpty.Visibility = openOrders.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
            TicketsEmpty.Visibility = allTickets.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
            RemoteActionsHint.Visibility = data.Remote || (data.Online && !data.LocalControl)
                ? Visibility.Visible : Visibility.Collapsed;

            bool canManageLocal = data.LocalControl;
            StartBotButton.IsEnabled = !data.Remote && !data.Online && !canManageLocal;
            RestartBotButton.IsEnabled = canManageLocal;
            StopBotButton.IsEnabled = canManageLocal;

            UpdateSettingsPaths();
            DrawMetricCharts(data);
            UpdateUpdateButtons();
        }

        private void SetService(TextBlock label, System.Windows.Shapes.Ellipse dot, string state, bool ok)
        {
            label.Text = state;
            label.Foreground = ok ? successBrush : warningBrush;
            dot.Fill = ok ? successBrush : warningBrush;
        }

        private void DrawMetricCharts(DashboardSnapshot data)
        {
            double cpu;
            double memory;
            if (Double.TryParse(data.CpuPercent, NumberStyles.Float, CultureInfo.InvariantCulture, out cpu))
                AddSample(cpuSamples, Math.Max(0, Math.Min(100, cpu)));
            if (Double.TryParse(data.MemoryMb, NumberStyles.Float, CultureInfo.InvariantCulture, out memory))
                AddSample(memorySamples, Math.Max(0, memory));
            DrawAllCharts();
        }

        private static void AddSample(Queue<double> queue, double value)
        {
            queue.Enqueue(value);
            while (queue.Count > 30) queue.Dequeue();
        }

        private void DrawAllCharts()
        {
            DrawChart(CpuChart, CpuLine, CpuArea, cpuSamples.ToArray(), 100);
            DrawChart(MemoryChart, MemoryLine, MemoryArea, memorySamples.ToArray(), 512);
            DrawChart(CpuLargeChart, CpuLargeLine, CpuLargeArea, cpuSamples.ToArray(), 100);
            double memoryMax = Math.Max(128, memorySamples.Count == 0 ? 128 : Math.Ceiling(memorySamples.Max() / 128) * 128);
            DrawChart(MemoryLargeChart, MemoryLargeLine, MemoryLargeArea, memorySamples.ToArray(), memoryMax);
        }

        private static void DrawChart(Canvas canvas, System.Windows.Shapes.Polyline line,
            System.Windows.Shapes.Polyline area, double[] values, double maxValue)
        {
            if (canvas == null || line == null || area == null) return;
            double width = Math.Max(2, canvas.ActualWidth);
            double height = Math.Max(2, canvas.ActualHeight);
            if (values == null || values.Length < 2)
            {
                line.Points = new PointCollection();
                area.Points = new PointCollection();
                return;
            }

            PointCollection points = new PointCollection();
            PointCollection fill = new PointCollection { new Point(0, height) };
            for (int i = 0; i < values.Length; i++)
            {
                double x = (width - 2) * i / (values.Length - 1);
                double normalized = Math.Max(0, Math.Min(1, values[i] / Math.Max(1, maxValue)));
                double y = height - 3 - normalized * (height - 9);
                Point point = new Point(x + 1, y);
                points.Add(point);
                fill.Add(point);
            }
            fill.Add(new Point(width, height));
            line.Points = points;
            area.Points = fill;
        }

        private async Task LoadBotAvatarAsync()
        {
            try
            {
                string url = await service.FetchBotAvatarUrlAsync();
                if (String.IsNullOrWhiteSpace(url)) return;
                using (HttpClient client = new HttpClient())
                using (Stream stream = await client.GetStreamAsync(url))
                using (MemoryStream memory = new MemoryStream())
                {
                    await stream.CopyToAsync(memory);
                    memory.Position = 0;
                    BitmapImage bitmap = new BitmapImage();
                    bitmap.BeginInit();
                    bitmap.CacheOption = BitmapCacheOption.OnLoad;
                    bitmap.StreamSource = memory;
                    bitmap.EndInit();
                    bitmap.Freeze();
                    Dispatcher.Invoke(() =>
                    {
                        BotAvatar.Fill = new ImageBrush(bitmap) { Stretch = Stretch.UniformToFill };
                    });
                }
            }
            catch (Exception error)
            {
                AppendActivity("Avatar do bot indisponível: " + error.Message);
            }
        }

        private void Service_ProcessChanged()
        {
            Dispatcher.BeginInvoke(new Action(async () => await RefreshSnapshot()));
        }

        private void Service_LogReceived(string line)
        {
            Dispatcher.BeginInvoke(new Action(() =>
            {
                LogEntry entry = AppendActivity(line);
                if (activePage == "activity" && entry != null) ActivityList.ScrollIntoView(entry);
            }));
        }

        private LogEntry AppendActivity(string raw)
        {
            LogEntry entry = ParseLogEntry(raw);
            string key = entry.Source + "|" + entry.Level + "|" + entry.Message;
            if (String.Equals(lastLogKey, key, StringComparison.Ordinal)
                && DateTime.Now - lastLogAt < TimeSpan.FromSeconds(2))
                return activityItems.FirstOrDefault();
            lastLogKey = key;
            lastLogAt = DateTime.Now;
            activityItems.Insert(0, entry);
            while (activityItems.Count > 180) activityItems.RemoveAt(activityItems.Count - 1);
            return entry;
        }

        private LogEntry ParseLogEntry(string raw)
        {
            string value = raw ?? "";
            string time = DateTime.Now.ToString("HH:mm:ss");
            string source = "CENTRAL";
            string message = value.Trim();
            Match formatted = Regex.Match(message, @"^\[(?<date>\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\]\s+\[(?<source>[^\]]+)\]\s*(?<message>.*)$");
            if (formatted.Success)
            {
                DateTime parsed;
                if (DateTime.TryParse(formatted.Groups["date"].Value, CultureInfo.InvariantCulture, DateTimeStyles.AssumeLocal, out parsed))
                    time = parsed.ToString("HH:mm:ss");
                source = formatted.Groups["source"].Value.Trim();
                message = formatted.Groups["message"].Value.Trim();
            }
            else
            {
                Match shortLine = Regex.Match(message, @"^(?<time>\d{2}:\d{2}:\d{2})\s{2}(?<source>.*?)\s{2}(?<message>.*)$");
                if (shortLine.Success)
                {
                    time = shortLine.Groups["time"].Value;
                    source = shortLine.Groups["source"].Value.Trim();
                    message = shortLine.Groups["message"].Value.Trim();
                }
            }

            string level = "INFO";
            Match levelMatch = Regex.Match(message, @"^\[(?<level>SUCCESS|ERROR|WARN|WARNING|INFO|DEBUG|FATAL)\]\s*", RegexOptions.IgnoreCase);
            if (levelMatch.Success)
            {
                level = levelMatch.Groups["level"].Value.ToUpperInvariant();
                message = message.Substring(levelMatch.Length).Trim();
            }
            if (level == "WARNING") level = "WARN";
            if (level == "INFO" && (source.IndexOf("erro", StringComparison.OrdinalIgnoreCase) >= 0
                || message.IndexOf("SyntaxError:", StringComparison.OrdinalIgnoreCase) >= 0
                || message.IndexOf("Error [ERR_", StringComparison.OrdinalIgnoreCase) >= 0
                || message.StartsWith("at ", StringComparison.OrdinalIgnoreCase)))
                level = "ERROR";
            if (source.Equals("ASTHEN BOT", StringComparison.OrdinalIgnoreCase)) source = "BOT";
            message = message.Replace("\t", " ").Trim();
            if (message.Length > 420) message = message.Substring(0, 417) + "...";

            Brush levelBrush = level == "ERROR" || level == "FATAL" ? dangerBrush
                : level == "WARN" ? warningBrush
                : level == "SUCCESS" ? successBrush
                : dimBrush;
            Color color = ((SolidColorBrush)levelBrush).Color;
            return new LogEntry
            {
                Time = time, Level = level, Source = source, Message = message,
                LevelBrush = levelBrush,
                LevelBack = new SolidColorBrush(Color.FromArgb(38, color.R, color.G, color.B))
            };
        }

        private void LoadActivity()
        {
            activityItems.Clear();
            lastLogKey = "";
            foreach (string line in service.RecentLogs().Take(180).Reverse())
                AppendActivity(line);
        }

        private void ClearLogs_Click(object sender, RoutedEventArgs e)
        {
            if (MessageBox.Show("Apagar os logs locais do CENTRAL ASTHEN e do bot?", "Limpar logs",
                MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
            try
            {
                service.ClearLogs();
                activityItems.Clear();
                lastLogKey = "";
                lastLogAt = DateTime.MinValue;
                ShowToast("Logs locais apagados.");
            }
            catch (Exception error) { ShowToast("Não foi possível limpar os logs: " + error.Message); }
        }

        private async Task RunUiAction(Func<Task> action, string successMessage)
        {
            if (actionBusy) return;
            actionBusy = true;
            UpdateUpdateButtons();
            Cursor = System.Windows.Input.Cursors.Wait;
            try
            {
                await action();
                ShowToast(successMessage);
                await RefreshSnapshot();
                LoadActivity();
            }
            catch (Exception error)
            {
                ShowToast(error.Message);
                AppendActivity("Ação não concluída: " + error.Message);
            }
            finally
            {
                actionBusy = false;
                Cursor = System.Windows.Input.Cursors.Arrow;
                UpdateUpdateButtons();
            }
        }

        private void LoadServerConfig()
        {
            ServerDirectoryBox.Text = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "MinecraftServer");
            try { var data = new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(File.ReadAllText(serverConfigPath)); if(data!=null){ServerDirectoryBox.Text=data.ContainsKey("dir")?data["dir"]:ServerDirectoryBox.Text; ServerJarBox.Text=data.ContainsKey("jar")?data["jar"]:"paper.jar"; ServerJavaBox.Text=data.ContainsKey("java")?data["java"]:"java"; ServerXmsBox.Text=data.ContainsKey("xms")?data["xms"]:"2G"; ServerXmxBox.Text=data.ContainsKey("xmx")?data["xmx"]:"4G";} } catch { }
            UpdateServerState();
        }
        private void SaveServerConfig_Click(object sender, RoutedEventArgs e)
        {
            if (TrySaveServerConfig()) ShowToast("Configuração salva.");
        }

        private bool TrySaveServerConfig()
        {
            try
            {
                if (String.IsNullOrWhiteSpace(ServerDirectoryBox.Text)
                    || String.IsNullOrWhiteSpace(ServerJarBox.Text)
                    || String.IsNullOrWhiteSpace(ServerJavaBox.Text)
                    || !Regex.IsMatch(ServerXmsBox.Text, @"^\d{1,3}[MG]$", RegexOptions.IgnoreCase)
                    || !Regex.IsMatch(ServerXmxBox.Text, @"^\d{1,3}[MG]$", RegexOptions.IgnoreCase))
                    throw new InvalidOperationException("Confira a pasta, o JAR, o Java e as memórias (ex.: 2G e 4G).");
                Directory.CreateDirectory(Path.GetDirectoryName(serverConfigPath));
                File.WriteAllText(serverConfigPath, new JavaScriptSerializer().Serialize(new Dictionary<string, string>
                {
                    { "dir", Path.GetFullPath(ServerDirectoryBox.Text) },
                    { "jar", Path.GetFileName(ServerJarBox.Text) },
                    { "java", ServerJavaBox.Text.Trim() },
                    { "xms", ServerXmsBox.Text.ToUpperInvariant() },
                    { "xmx", ServerXmxBox.Text.ToUpperInvariant() }
                }));
                return true;
            }
            catch (Exception ex) { ShowToast(ex.Message); return false; }
        }
        private void ChooseServerFolder_Click(object sender, RoutedEventArgs e) { using(Forms.FolderBrowserDialog d=new Forms.FolderBrowserDialog()){d.Description="Selecione a pasta do servidor Paper";if(d.ShowDialog()==Forms.DialogResult.OK)ServerDirectoryBox.Text=d.SelectedPath;} }
        private void StartServer_Click(object sender, RoutedEventArgs e)
        {
            try
            {
                if (serverProcess != null && !serverProcess.HasExited)
                    throw new InvalidOperationException("O servidor já está em execução.");
                if (!TrySaveServerConfig()) return;
                if (!Directory.Exists(ServerDirectoryBox.Text)) throw new InvalidOperationException("Pasta do servidor não encontrada.");
                string jar = Path.GetFileName(ServerJarBox.Text);
                if (!File.Exists(Path.Combine(ServerDirectoryBox.Text, jar))) throw new InvalidOperationException("Arquivo JAR não encontrado na pasta selecionada.");
                Process p = new Process
                {
                    StartInfo = new ProcessStartInfo
                    {
                        FileName = ServerJavaBox.Text.Trim(),
                        Arguments = "-Xms" + ServerXmsBox.Text + " -Xmx" + ServerXmxBox.Text + " -jar \"" + jar + "\" nogui",
                        WorkingDirectory = ServerDirectoryBox.Text,
                        UseShellExecute = false, CreateNoWindow = true,
                        RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
                    },
                    EnableRaisingEvents = true
                };
                p.OutputDataReceived += (senderProcess, args) => { if (args.Data != null) Dispatcher.BeginInvoke(new Action(() => AddServerLine(args.Data))); };
                p.ErrorDataReceived += (senderProcess, args) => { if (args.Data != null) Dispatcher.BeginInvoke(new Action(() => AddServerLine("[erro] " + args.Data))); };
                p.Exited += (senderProcess, args) => Dispatcher.BeginInvoke(new Action(UpdateServerState));
                if (!p.Start()) throw new InvalidOperationException("Java não iniciou.");
                serverProcess = p;
                serverStartedAt = DateTime.Now;
                p.BeginOutputReadLine(); p.BeginErrorReadLine(); UpdateServerState();
            }
            catch (Exception ex) { ShowToast(ex.Message); AppendActivity("Servidor: " + ex.Message); }
        }
        private void AddServerLine(string line)
        {
            ServerConsoleList.Items.Add(line);
            while (ServerConsoleList.Items.Count > 1000) ServerConsoleList.Items.RemoveAt(0);
            ServerConsoleList.ScrollIntoView(line);
            Match players = Regex.Match(line ?? "", @"There are\s+(?<online>\d+)\s+of a max of\s+(?<max>\d+)\s+players online(?::\s*(?<names>.*))?", RegexOptions.IgnoreCase);
            if (players.Success)
            {
                string count = players.Groups["online"].Value + " / " + players.Groups["max"].Value;
                string names = players.Groups["names"].Value.Trim();
                ServerPlayersLabel.Text = count;
                ServerPlayersDetail.Text = String.IsNullOrWhiteSpace(names) ? "Nenhum jogador online" : names;
                UpdateOverviewServerFacts();
            }
        }
        private void UpdateServerState()
        {
            bool online = serverProcess != null && !serverProcess.HasExited;
            string state = online ? "Online · processo iniciado pelo CENTRAL ASTHEN" : "Offline · início manual";
            if (ServerStateLabel != null) ServerStateLabel.Text = state;
            if (OverviewServerState != null) OverviewServerState.Text = state;
            if (ServerJavaLabel != null)
                ServerJavaLabel.Text = (String.IsNullOrWhiteSpace(ServerJavaBox.Text) ? "java" : ServerJavaBox.Text.Trim())
                    + " · " + ServerXmsBox.Text + " / " + ServerXmxBox.Text;
            if (ServerUptimeLabel != null)
                ServerUptimeLabel.Text = online && serverStartedAt.HasValue
                    ? (DateTime.Now - serverStartedAt.Value).ToString(@"hh\:mm\:ss")
                    : "Offline";
            UpdateOverviewServerFacts();
        }

        private void UpdateOverviewServerFacts()
        {
            if (OverviewServerFacts == null) return;
            string players = ServerPlayersLabel == null || ServerPlayersLabel.Text == "—" ? "jogadores —" : "jogadores " + ServerPlayersLabel.Text;
            string uptime = ServerUptimeLabel == null || ServerUptimeLabel.Text == "Offline" ? "sessão —" : "sessão " + ServerUptimeLabel.Text;
            string bridge = ServerBridgeState == null ? "Bridge —" : "Bridge " + ServerBridgeState.Text;
            OverviewServerFacts.Text = players + " · " + uptime + " · " + bridge;
        }

        private void RefreshPlayers_Click(object sender, RoutedEventArgs e)
        {
            try
            {
                if (serverProcess == null || serverProcess.HasExited)
                    throw new InvalidOperationException("Servidor offline.");
                serverProcess.StandardInput.WriteLine("list");
                ServerPlayersDetail.Text = "Consultando jogadores...";
            }
            catch (Exception ex) { ShowToast(ex.Message); }
        }
        private void SendServerCommand_Click(object sender,RoutedEventArgs e){try{if(serverProcess==null||serverProcess.HasExited)throw new InvalidOperationException("Servidor offline.");string cmd=ServerCommandBox.Text.Trim();if(cmd.Length==0||cmd.Contains("\\n")||cmd.Contains("\\r"))return;serverProcess.StandardInput.WriteLine(cmd);ServerCommandBox.Clear();}catch(Exception ex){ShowToast(ex.Message);}}
        private void ServerCommand_KeyDown(object sender,KeyEventArgs e){if(e.Key==Key.Enter){SendServerCommand_Click(sender,e);e.Handled=true;}}
        private async void StopServer_Click(object sender,RoutedEventArgs e){try{if(serverProcess==null||serverProcess.HasExited)return;if(MessageBox.Show("Enviar stop para salvar o mundo e encerrar?","CENTRAL ASTHEN",MessageBoxButton.YesNo,MessageBoxImage.Question)!=MessageBoxResult.Yes)return;serverProcess.StandardInput.WriteLine("stop");await Task.Run(()=>serverProcess.WaitForExit(90000));UpdateServerState();}catch(Exception ex){ShowToast(ex.Message);}}

        private async void StartBot_Click(object sender, RoutedEventArgs e)
        {
            await RunUiAction(() => service.StartBotAsync(), "Bot iniciado.");
        }

        private async void StopBot_Click(object sender, RoutedEventArgs e)
        {
            MessageBoxResult confirm = MessageBox.Show("Parar o ASTHEN BOT neste computador?", "CENTRAL ASTHEN",
                MessageBoxButton.YesNo, MessageBoxImage.Question);
            if (confirm != MessageBoxResult.Yes) return;
            await RunUiAction(() => service.StopBotAsync(), "Bot parado.");
        }

        private async void RestartBot_Click(object sender, RoutedEventArgs e)
        {
            await RunUiAction(async () =>
            {
                await service.StopBotAsync();
                await Task.Delay(800);
                await service.StartBotAsync();
            }, "Bot reiniciado.");
        }

        private TicketSummary GetTicketFromButton(object sender)
        {
            Button button = sender as Button;
            return button == null ? null : button.Tag as TicketSummary;
        }

        private void OpenTicket_Click(object sender, RoutedEventArgs e)
        {
            TicketSummary ticket = GetTicketFromButton(sender);
            if (ticket == null) return;
            try { service.OpenDiscordChannel(ticket.GuildId, ticket.ChannelId); }
            catch (Exception error) { ShowToast(error.Message); }
        }

        private async void ApproveOrder_Click(object sender, RoutedEventArgs e)
        {
            TicketSummary ticket = GetTicketFromButton(sender);
            if (ticket == null) return;
            MessageBoxResult confirm = MessageBox.Show(
                "Aprovar o pagamento de " + (ticket.MinecraftNick ?? "este jogador") + " pelo produto " + ticket.KitName + "?\r\n\r\nA Central vai usar o fluxo normal de estoque e entrega do bot.",
                "Confirmar aprovação", MessageBoxButton.YesNo, MessageBoxImage.Question);
            if (confirm != MessageBoxResult.Yes) return;
            await RunUiAction(async () =>
            {
                await service.SendManagerActionAsync("order.approve", ticket.ChannelId);
                await Task.Delay(800);
            }, "Pedido aprovado. Entrega iniciada pelo bot.");
        }

        private async void RejectOrder_Click(object sender, RoutedEventArgs e)
        {
            TicketSummary ticket = GetTicketFromButton(sender);
            if (ticket == null) return;
            MessageBoxResult confirm = MessageBox.Show(
                "Recusar este pedido? O ticket será arquivado pelo fluxo normal do bot.",
                "Confirmar recusa", MessageBoxButton.YesNo, MessageBoxImage.Warning);
            if (confirm != MessageBoxResult.Yes) return;
            await RunUiAction(async () =>
            {
                await service.SendManagerActionAsync("order.reject", ticket.ChannelId);
                await Task.Delay(500);
            }, "Pedido recusado e ticket arquivado.");
        }

        private async void CloseTicket_Click(object sender, RoutedEventArgs e)
        {
            TicketSummary ticket = GetTicketFromButton(sender);
            if (ticket == null) return;
            MessageBoxResult confirm = MessageBox.Show(
                "Fechar e arquivar este ticket? A transcrição será enviada para #logs.",
                "Fechar ticket", MessageBoxButton.YesNo, MessageBoxImage.Question);
            if (confirm != MessageBoxResult.Yes) return;
            await RunUiAction(async () =>
            {
                await service.SendManagerActionAsync("ticket.close", ticket.ChannelId);
                await Task.Delay(500);
            }, "Ticket arquivado.");
        }

        private void UpdateSettingsPaths()
        {
            if (service == null) return;
            BotFolderText.Text = service.BotPath;
            EnvPathText.Text = service.EnvPath;
            if (snapshot != null)
            {
                SettingsDiscord.Text = "Discord  ·  " + (snapshot.DiscordOnline ? "Conectado" : "Desconectado");
                SettingsSupabase.Text = "Supabase  ·  " + (snapshot.SupabaseOnline ? "Conectado" : "Sem resposta");
                SettingsBridge.Text = "Minecraft Bridge  ·  " + snapshot.MinecraftState;
            }
        }

        private void OpenEnv_Click(object sender, RoutedEventArgs e)
        {
            try { service.OpenEnv(); }
            catch (Exception error) { ShowToast(error.Message); }
        }

        private void OpenBotFolder_Click(object sender, RoutedEventArgs e)
        {
            try { service.OpenBotFolder(); }
            catch (Exception error) { ShowToast(error.Message); }
        }

        private void OpenLogs_Click(object sender, RoutedEventArgs e)
        {
            try { service.OpenLogFolder(); }
            catch (Exception error) { ShowToast(error.Message); }
        }

        private void ChooseBotFolder_Click(object sender, RoutedEventArgs e)
        {
            using (Forms.FolderBrowserDialog dialog = new Forms.FolderBrowserDialog())
            {
                dialog.Description = "Selecione a pasta raiz do ASTHEN BOT";
                dialog.SelectedPath = service.BotPath;
                if (dialog.ShowDialog() != Forms.DialogResult.OK) return;
                try
                {
                    service.SetBotFolder(dialog.SelectedPath);
                    ShowToast("Pasta do bot vinculada.");
                    UpdateSettingsPaths();
                    _ = RefreshSnapshot();
                }
                catch (Exception error) { ShowToast(error.Message); }
            }
        }

        private void Autostart_Changed(object sender, RoutedEventArgs e)
        {
            if (suppressAutostart || service == null) return;
            try
            {
                service.SetAutostart(AutostartCheckBox.IsChecked == true);
                ShowToast(AutostartCheckBox.IsChecked == true ? "Inicialização ativada." : "Inicialização desativada.");
            }
            catch (Exception error)
            {
                ShowToast(error.Message);
                suppressAutostart = true;
                AutostartCheckBox.IsChecked = service.AutostartEnabled();
                suppressAutostart = false;
            }
        }

        private async Task CheckAllUpdates(bool showResult)
        {
            try
            {
                appUpdate = await service.CheckUpdateAsync(true);
                AppUpdateCurrent.Text = "Instalada  v" + appUpdate.Current;
                AppUpdateLatest.Text = "Disponível  v" + appUpdate.Latest;
                AppUpdateNotes.Text = appUpdate.Notes;
            }
            catch (Exception error)
            {
                appUpdate = null;
                AppUpdateCurrent.Text = "Instalada  v" + CentralService.AppVersion;
                AppUpdateLatest.Text = "Disponível  —";
                AppUpdateNotes.Text = "Falha na verificação. Tente novamente.";
                if (showResult) ShowToast("Central: " + error.Message);
            }

            try
            {
                botUpdate = await service.CheckUpdateAsync(false);
                BotUpdateCurrent.Text = "Instalada  v" + botUpdate.Current;
                BotUpdateLatest.Text = "Disponível  v" + botUpdate.Latest;
                BotUpdateNotes.Text = botUpdate.Notes;
            }
            catch (Exception error)
            {
                botUpdate = null;
                BotUpdateCurrent.Text = "Instalada  —";
                BotUpdateLatest.Text = "Disponível  —";
                BotUpdateNotes.Text = service.IsBotFolderAvailable ? "Falha na verificação. Tente novamente." : "Vincule a pasta do bot para consultar.";
                if (showResult) ShowToast("Bot: " + error.Message);
            }
            UpdateUpdateButtons();
            if (showResult) ShowToast("Verificação concluída.");
        }

        private void UpdateUpdateButtons()
        {
            BotUpdateButton.IsEnabled = botUpdate != null && botUpdate.Available && !service.IsLocalRunning && !actionBusy;
            AppUpdateButton.IsEnabled = appUpdate != null && appUpdate.Available && !actionBusy;
        }

        private async void CheckUpdates_Click(object sender, RoutedEventArgs e)
        {
            await CheckAllUpdates(true);
        }

        private async void InstallBotUpdate_Click(object sender, RoutedEventArgs e)
        {
            if (botUpdate == null) return;
            MessageBoxResult confirm = MessageBox.Show(
                "Atualizar o ASTHEN BOT? O .env, data, backups e plugins serão preservados.",
                "Atualizar bot", MessageBoxButton.YesNo, MessageBoxImage.Question);
            if (confirm != MessageBoxResult.Yes) return;
            await RunUiAction(() => service.InstallBotUpdateAsync(botUpdate), "Bot atualizado.");
            await CheckAllUpdates(false);
        }

        private async void InstallAppUpdate_Click(object sender, RoutedEventArgs e)
        {
            if (appUpdate == null || !appUpdate.Available || actionBusy) return;
            MessageBoxResult confirm = MessageBox.Show(
                "Baixar e instalar o CENTRAL ASTHEN (build " + appUpdate.Latest + ")? O instalador verifica o SHA-256 e preserva os dados do bot.",
                "Atualizar CENTRAL ASTHEN", MessageBoxButton.YesNo, MessageBoxImage.Question);
            if (confirm != MessageBoxResult.Yes) return;
            actionBusy = true;
            AppUpdateButton.IsEnabled = false;
            Cursor = Cursors.Wait;
            try
            {
                await service.InstallAppUpdateAsync(appUpdate);
            }
            catch (Exception error)
            {
                ShowToast("Falha ao baixar o CENTRAL ASTHEN: " + error.Message);
                AppendActivity("Download do CENTRAL ASTHEN não concluído: " + error.Message);
                actionBusy = false;
                Cursor = Cursors.Arrow;
                UpdateUpdateButtons();
            }
        }

        private void ShowToast(string message)
        {
            ToastText.Text = message;
            ToastHost.Visibility = Visibility.Visible;
            toastVisible = true;
            Task.Delay(3600).ContinueWith(_ =>
            {
                Dispatcher.BeginInvoke(new Action(() =>
                {
                    if (!toastVisible) return;
                    ToastHost.Visibility = Visibility.Collapsed;
                    toastVisible = false;
                }));
            });
        }
    }
}