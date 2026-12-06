using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace BienesNacionalesInstaller
{
    static class Program
    {
        [DllImport("shell32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        static extern void SHChangeNotify(int wEventId, int uFlags, IntPtr dwItem1, IntPtr dwItem2);

        [STAThread]
        static void Main()
        {
            string appUrl = "https://bienes-nacionales.vercel.app/";
            string appDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "BienesNacionales"
            );
            string iconPath = Path.Combine(appDir, "bienes_nacionales_v2.ico");

            try
            {
                if (!Directory.Exists(appDir))
                {
                    Directory.CreateDirectory(appDir);
                }

                // Extraer el icono HD incrustado como recurso sin pérdida de calidad
                try
                {
                    using (Stream resStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico"))
                    {
                        if (resStream != null)
                        {
                            using (FileStream fs = new FileStream(iconPath, FileMode.Create, FileAccess.Write))
                            {
                                byte[] buffer = new byte[8192];
                                int read;
                                while ((read = resStream.Read(buffer, 0, buffer.Length)) > 0)
                                {
                                    fs.Write(buffer, 0, read);
                                }
                            }
                        }
                    }
                }
                catch { }

                // Buscar Chrome o Edge instalado
                string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
                string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)") ?? pf;
                string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                string[] candidatos = new string[] {
                    Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"),
                    Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"),
                    Path.Combine(localApp, @"Google\Chrome\Application\chrome.exe"),
                    Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"),
                    Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe")
                };

                string browser = null;
                foreach (string path in candidatos)
                {
                    if (!string.IsNullOrEmpty(path) && File.Exists(path))
                    {
                        browser = path;
                        break;
                    }
                }

                if (browser == null)
                {
                    MessageBox.Show(
                        "No se encontró Google Chrome ni Microsoft Edge en esta PC.\nPor favor instala uno de los dos para usar Bienes Nacionales.",
                        "Bienes Nacionales",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Warning
                    );
                    return;
                }

                // Crear acceso directo en el Escritorio usando WScript.Shell
                string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                string lnkPath = Path.Combine(desktop, "Bienes Nacionales.lnk");

                Type shellType = Type.GetTypeFromProgID("WScript.Shell");
                object shell = Activator.CreateInstance(shellType);
                object shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
                Type scType = shortcut.GetType();

                scType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { browser });
                scType.InvokeMember("Arguments", BindingFlags.SetProperty, null, shortcut, new object[] { "--app=" + appUrl });
                scType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { Path.GetDirectoryName(browser) });
                scType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { "Sistema de Gestión e Inventario de Bienes Nacionales" });
                if (File.Exists(iconPath))
                {
                    scType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { iconPath });
                }
                scType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);

                // Notificar al Explorador de Windows para refrescar el icono inmediatamente
                SHChangeNotify(0x08000000, 0x0000, IntPtr.Zero, IntPtr.Zero);

                DialogResult resp = MessageBox.Show(
                    "¡Instalación completada!\n\nSe creó el acceso directo \"Bienes Nacionales\" en tu Escritorio.\n¿Deseas abrir la aplicación ahora?",
                    "Bienes Nacionales",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Information
                );

                if (resp == DialogResult.Yes)
                {
                    System.Diagnostics.Process.Start(browser, "--app=" + appUrl);
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "No se pudo completar la instalación:\n" + ex.Message,
                    "Bienes Nacionales - Error",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
            }
        }
    }
}
