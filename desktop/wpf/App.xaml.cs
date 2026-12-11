using System;
using System.Windows;

namespace AsthenCentral
{
    public partial class App : Application
    {
        protected override void OnStartup(StartupEventArgs e)
        {
            base.OnStartup(e);
            bool hidden = false;
            foreach (string arg in e.Args)
            {
                if (arg.Equals("--autostart", StringComparison.OrdinalIgnoreCase))
                    hidden = true;
            }

            MainWindow window = new MainWindow(hidden);
            MainWindow = window;
            window.Show();
        }
    }
}