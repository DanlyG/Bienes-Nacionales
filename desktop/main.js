/**
 * ==============================================================================
 * ENVOLTORIO DE ESCRITORIO CON ELECTRON (desktop/main.js)
 * ==============================================================================
 * Permite empaquetar la aplicación como un ejecutable .exe de Windows.
 * Abre una ventana nativa de escritorio sin bordes de navegador apuntando a:
 * - La URL desplegada en Vercel (si se configura APP_URL en variables de entorno), o
 * - El servidor local en http://localhost:3000.
 */

const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');

// URL de la aplicación (desplegada en Vercel o en local)
const TARGET_URL = process.env.APP_URL || 'http://localhost:3000';

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'Sistema de Gestión de Bienes Muebles Nacionales',
    icon: path.join(__dirname, '..', 'public', 'img', 'logo.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  // Cargar URL
  mainWindow.loadURL(TARGET_URL);

  // Ocultar barra de menú tradicional para apariencia de app de escritorio moderna
  Menu.setApplicationMenu(null);

  mainWindow.on('closed', () => {
    // Liberar referencia
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
