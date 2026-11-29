# 🖥️ Configuración de Escritorio Windows (.exe) con Electron

Esta carpeta contiene la configuración necesaria para compilar y ejecutar el **Sistema de Gestión de Bienes Nacionales** en una ventana nativa de escritorio de Windows (.exe).

---

## ⚙️ Cómo ejecutar en modo escritorio:

1. **Asegúrate de que la app web esté corriendo** (en local `npm start` o desplegada en Vercel).
2. Para probar la ventana de escritorio en modo desarrollo:
   ```bash
   # Si apuntas a tu URL de Vercel:
   set APP_URL=https://tu-proyecto.vercel.app
   npm run desktop

   # O si apuntas a tu servidor local (http://localhost:3000):
   npm run desktop
   ```

---

## 📦 Cómo generar el instalador `.exe` para Windows:

Para generar un archivo ejecutable `.exe` independiente para distribuir en computadoras institucionales:

1. Instala `electron-builder` en tus dependencias de desarrollo:
   ```bash
   npm install --save-dev electron-builder
   ```

2. Añade la configuración en `package.json`:
   ```json
   "build": {
     "appId": "com.bienesnacionales.app",
     "productName": "GestionBienesNacionales",
     "win": {
       "target": "nsis",
       "icon": "public/img/logo.png"
     }
   }
   ```

3. Ejecuta el empaquetador:
   ```bash
   npx electron-builder --win
   ```
   El archivo `.exe` se creará en la carpeta `dist/`.
