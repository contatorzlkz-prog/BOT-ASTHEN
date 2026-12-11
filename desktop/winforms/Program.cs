using System;
using System.Windows.Forms;

namespace AsthenCentral
{
    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += delegate(object sender, System.Threading.ThreadExceptionEventArgs e)
            {
                MessageBox.Show("A ASTHEN Central encontrou um erro inesperado.\r\n\r\n" + e.Exception.Message,
                    "ASTHEN Central", MessageBoxButtons.OK, MessageBoxIcon.Error);
            };

            using (CentralService service = new CentralService())
            {
                bool hidden = Array.Exists(args, a => String.Equals(a, "--autostart", StringComparison.OrdinalIgnoreCase));
                Application.Run(new CentralForm(service, hidden));
            }
        }
    }
}