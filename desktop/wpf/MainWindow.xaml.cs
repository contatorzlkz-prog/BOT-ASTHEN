using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Media.Animation;
using System.Windows.Shapes;
using System.Windows.Threading;
using Forms = System.Windows.Forms;

namespace AsthenCentral
{
    public partial class MainWindow : Window
    {
        private readonly CentralService service;
        private readonly DispatcherTimer refreshTimer;
        private readonly DispatcherTimer updateTimer;
        private readonly Forms.NotifyIcon tray;
        private readonly ObservableCollection<string> activityItems = new ObservableCollection<string>();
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

            ShowPage("overview");
        }

        private async void MainWindow_Loaded(object sender, RoutedEventArgs e)
        {
            try
            {
                await service.PrepareAsync();
                AppendActivity("Central pronta.");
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
                tray.ShowBalloonTip(1600, "ASTHEN Central", "Central ativa na bandeja.", Forms.ToolTipIcon.Info);
                try { await service.StartBotAsync(); }
                catch (Exception error) { ShowToast(error.Message); }
            }

            await RefreshSnapshot();
            LoadActivity();
            _ = LoadBotAvatarAsync();
            _ = CheckAllUpdates(false);
        }

        private Forms.NotifyIcon CreateTrayIcon()
        {
            Forms.ContextMenuStrip menu = new Forms.ContextMenuStrip();
            menu.Items.Add("Abrir ASTHEN Central", null, delegate { RestoreFromTray(); });
            menu.Items.Add(new Forms.ToolStripSeparator());
            menu.Items.Add("Iniciar bot", null, async delegate { await RunUiAction(() => service.StartBotAsync(), "Bot iniciado."); });
            menu.Items.Add("Parar bot", null, async delegate { await RunUiAction(() => service.StopBotAsync(), "Bot parado."); });
            menu.Items.Add(new Forms.ToolStripSeparator());
            menu.Items.Add("Sair", null, async delegate { await ExitApplicationAsync(); });

            Forms.NotifyIcon icon = new Forms.NotifyIcon
            {
                Text = "ASTHEN Central",
                ContextMenuStrip = menu,
                Visible = true
            };
            try { icon.Icon = System.Drawing.Icon.ExtractAssociatedIcon(Forms.Application.ExecutablePath) ?? System.Drawing.SystemIcons.Application; }
            catch { icon.Icon = System.Drawing.SystemIcons.Application; }
            icon.DoubleClick += delegate { RestoreFromTray(); };
            return icon;
        }

        private void RestoreFromTray()
        {
            Show();
            WindowState = WindowState.Normal;
            Activate();
        }

        private void MainWindow_StateChanged(object sender, EventArgs e)
        {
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
            tray.ShowBalloonTip(1000, "ASTHEN Central", "O aplicativo continua na bandeja.", Forms.ToolTipIcon.Info);
        }

        private async Task ExitApplicationAsync()
        {
            if (allowClose) return;
            allowClose = true;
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

            PageHeading.Text = page == "overview" ? "Visão geral" :
                page == "orders" ? "Pedidos" :
                page == "tickets" ? "Tickets" :
                page == "performance" ? "Desempenho" :
                page == "activity" ? "Atividade" :
                page == "settings" ? "Configurações" : "Atualizações";

            Button[] navButtons = { NavOverview };
            foreach (Button nav in FindVisualChildren<Button>(this).Where(b => b.Tag is string && new[] { "overview", "orders", "tickets", "performance", "activity", "settings", "updates" }.Contains((string)b.Tag)))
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
                page == "settings" ? SettingsPage : UpdatesPage;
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
            SidebarStatus.Text = badge;
            SidebarSource.Text = data.Remote ? "Host remoto · leitura" : (data.LocalControl ? "Processo local" : "Host local parado");
            HostSourceLabel.Text = data.Remote ? "HOST REMOTO" : (data.LocalControl ? "HOST LOCAL" : "LOCAL");
            UpdatedText.Text = "Atualizado " + DateTime.Now.ToString("HH:mm:ss");
            HeroState.Text = data.Remote
                ? (active ? "Conectado em outro computador" : "Processo remoto ativo · Discord conectando")
                : data.LocalControl
                    ? (active ? "Conectado ao Discord neste computador" : "Processo ativo · aguardando Discord")
                    : (active ? "Conectado ao Discord" : "Pronto para iniciar");
            BotVersionLabel.Text = "v" + (String.IsNullOrWhiteSpace(data.BotVersion) ? "—" : data.BotVersion);
            HostBadge.Background = active ? new SolidColorBrush(Color.FromRgb(25, 76, 61)) :
                connected ? new SolidColorBrush(Color.FromRgb(77, 61, 35)) :
                new SolidColorBrush(Color.FromRgb(41, 57, 72));
            HeaderDot.Fill = active ? successBrush : (connected ? warningBrush : dangerBrush);
            SidebarDot.Fill = HeaderDot.Fill;

            SetService(DiscordState, DiscordDot, data.DiscordState, data.DiscordOnline);
            SetService(MinecraftState, MinecraftDot, data.MinecraftState, data.MinecraftOnline);
            SetService(SupabaseState, SupabaseDot, data.SupabaseState, data.SupabaseOnline);
            DiscordDetail.Text = data.DiscordDetail;
            MinecraftDetail.Text = data.MinecraftDetail;
            SupabaseDetail.Text = data.SupabaseDetail;

            CpuValue.Text = data.CpuPercent + "%";
            MemoryValue.Text = data.MemoryMb + " MB";
            CpuLargeValue.Text = data.CpuPercent + "%";
            MemoryLargeValue.Text = data.MemoryMb + " MB";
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
                AppendActivity(line);
                if (activePage == "activity") ActivityList.ScrollIntoView(line);
            }));
        }

        private void AppendActivity(string line)
        {
            string item = DateTime.Now.ToString("HH:mm:ss") + "  " + line;
            if (activityItems.Count == 0 || !String.Equals(activityItems[0], item, StringComparison.Ordinal))
                activityItems.Insert(0, item);
            while (activityItems.Count > 120) activityItems.RemoveAt(activityItems.Count - 1);
        }

        private void LoadActivity()
        {
            activityItems.Clear();
            foreach (string line in service.RecentLogs().Take(120))
                activityItems.Add(line);
        }

        private async Task RunUiAction(Func<Task> action, string successMessage)
        {
            if (actionBusy) return;
            actionBusy = true;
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
            }
        }

        private async void StartBot_Click(object sender, RoutedEventArgs e)
        {
            await RunUiAction(() => service.StartBotAsync(), "Bot iniciado.");
        }

        private async void StopBot_Click(object sender, RoutedEventArgs e)
        {
            MessageBoxResult confirm = MessageBox.Show("Parar o ASTHEN BOT neste computador?", "ASTHEN Central",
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
                AppUpdateNotes.Text = "Não foi possível consultar agora.";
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
                BotUpdateNotes.Text = "Vincule a pasta do bot para consultar.";
                if (showResult) ShowToast("Bot: " + error.Message);
            }
            UpdateUpdateButtons();
            if (showResult) ShowToast("Verificação concluída.");
        }

        private void UpdateUpdateButtons()
        {
            bool runningOrRemote = snapshot != null && (snapshot.Online || snapshot.Remote);
            BotUpdateButton.IsEnabled = botUpdate != null && botUpdate.Available && !service.IsLocalRunning && !runningOrRemote;
            AppUpdateButton.IsEnabled = appUpdate != null && appUpdate.Available;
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
            if (appUpdate == null) return;
            await RunUiAction(() => service.InstallAppUpdateAsync(appUpdate), "Instalador iniciado.");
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