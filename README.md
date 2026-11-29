# 🏛️ PWA de Gestión e Inventario de Bienes Muebles Nacionales

Aplicación Web Progresiva (**PWA**), *responsive* y segura para la administración, inventario, escaneo QR y trazabilidad patrimonial de **Bienes Muebles Nacionales**, diseñada bajo lineamientos de clasificación oficial.

---

## 📋 Novedades y Características Principales

1. **Modales Estéticos Personalizados (Sin `alert()`, `confirm()` ni `prompt()` nativos):**
   - Todos los diálogos de notificación (éxito, error y confirmación) han sido reemplazados por modales diseñados a medida con la paleta institucional naranja y lila/morado.
   - **Modal estilizado en "Buscar Bien":** Presenta dos opciones claras:
     1. Campo para ingresar el **Número de Bien** o QR y consultar la ficha.
     2. Botón integrado para **Escanear con Cámara QR** directamente.
2. **Navegación Móvil y Retroceso Intuitivo:**
   - **Flecha de retroceso (`← Volver al Inicio`):** Presente en la parte superior de todas las subvistas (Base de Datos, Escáner, Desincorporación y Control de Usuarios).
   - **Barra de navegación móvil ultra-limpia:** En teléfonos móviles muestra **únicamente los íconos**, evitando desbordamientos o textos apretados.
3. **Avatar Predeterminado y Limpieza de Sesión:**
   - Fallback automático con silueta institucional limpia (`/public/img/default-avatar.svg`) ante imágenes ausentes o errores de carga (`onerror`).
   - Al cerrar sesión (`Logout`), los campos de usuario y contraseña quedan totalmente limpios para garantizar la privacidad institucional.
   - Mensajes de error claros y diferenciados: **"Usuario inválido"** o **"Contraseña inválida"**.
   - **Botón de ojito en TODAS las contraseñas:** Presente en login, cambio de contraseña en perfil, creación de usuarios y reseteo provisorio.
4. **Roles, Creación de Administradores y Privacidad Absoluta de `Root`:**
   - Los **`administradores`** pueden crear tanto usuarios **`trabajador`** como otros **`administrador`** (con foto opcional).
   - **Invisibilidad absoluta del superusuario `root`:** En el panel de gestión del Administrador no aparece el usuario `root` ni ningún enlace hacia su auditoría de seguridad.
   - **Control de horas silencioso:** No se muestra ningún reloj o contador invasivo a trabajadores ni administradores; el tiempo activo se registra silenciosamente para inspección exclusiva del `root`.
5. **Clasificación Oficial y Áreas Dinámicas:**
   - Se eliminaron las siglas "SUDEBIP" de todas las etiquetas visibles, normalizándose a **`Clasificación`**.
   - Los selectores despliegan el código y la descripción clara (ej: `20100-0000 — Equipos de Procesamiento de Datos y Computación`).
   - **Áreas / Unidades de Trabajo dinámicas:** Selector con opción **`+ Añadir nueva...`** que permite registrar y guardar áreas en la base de datos al instante.
   - **Cintillo visual al editar:** Al pulsar el lápiz en la ficha del bien, se activa un cintillo naranja destacado: *Modo edición activo — Puedes modificar los campos*.
   - **Botón "Asociar con otro bien":** Permite ingresar el número de un bien existente y autorrellenar automáticamente el número de bien, área, custodio y clasificación para registrar periféricos rápidamente.
6. **Filtro por Responsable y Generador de QR Consecutivo Sincronizado:**
   - Filtro desplegable en el inventario por **`Responsable`**, incluyendo la opción **"Sin responsable asignado"**.
   - El generador de etiquetas QR calcula el siguiente correlativo libre (ej: `QR-012` tras `QR-011`), bloqueando duplicados.
7. **Plantilla Maestra Institucional (Formato Caracas):**
   - El Administrador puede consultar o cargar la plantilla oficial maestra (`.xlsx`).
   - Las exportaciones (`Bienes_Operativos.xlsx` y `Bienes_Inoperativos.xlsx`) se generan respetando fielmente las columnas oficiales de la plantilla Caracas activa.

---

## 📁 Estructura del Proyecto

```text
bienes-nacionales/
├── api/
│   └── index.js                      # Entrada Serverless para Vercel (@vercel/node)
├── database/
│   ├── db.js                         # Abstracción de BD (Turso LibSQL Cloud / SQLite local)
│   ├── schema.sql                    # Esquema DDL con áreas, sesiones y plantillas
│   ├── seed.js                       # Siembra con áreas, plantilla Caracas y bienes correlativos
│   ├── test-api.js                   # Suite de pruebas automatizadas (10 tests de integración)
│   └── create-icons.js               # Generador de iconos SVG y placeholders
├── desktop/
│   ├── main.js                       # Proceso Electron para ventana de escritorio Windows (.exe)
│   └── README.md                     # Guía de empaquetado con electron-builder
├── public/
│   ├── img/
│   │   ├── logo.png                  # Placeholder del logotipo institucional (Reemplazable)
│   │   ├── default-avatar.svg        # Avatar predeterminado institucional
│   │   ├── icon-192.png              # Icono PWA para pantalla de inicio (192x192)
│   │   └── icon-512.png              # Icono PWA para pantalla de inicio (512x512)
│   ├── index.html                    # SPA semántica con modales estéticos y navegación adaptativa
│   ├── app.js                        # Lógica frontend reactiva (modales, QR correlativo, áreas)
│   ├── styles.css                    # Animación láser de cámara, splash screen y estilos print
│   ├── manifest.webmanifest          # Manifiesto PWA para instalación móvil y desktop
│   └── service-worker.js             # Service Worker ligero con estrategia Online-First
├── src/
│   ├── controllers/
│   │   ├── auditController.js        # Historial de bienes y auditoría de seguridad
│   │   ├── authController.js         # Login, sesiones silenciosas y gestión de usuarios
│   │   ├── bienesController.js       # CRUD de bienes, filtro responsable y QR correlativo
│   │   ├── desincorporarController.js# Desincorporación selectiva e informes
│   │   ├── excelController.js        # Importador tolerante y maestro de plantilla Caracas
│   │   ├── statsController.js        # Dashboard, clasificación y áreas dinámicas
│   │   └── sudebipController.js      # Catálogo oficial de clasificación
│   ├── middleware/
│   │   └── auth.js                   # Verificación de JWT (8h continuas) y autorización RBAC
│   └── routes/
│       └── api.js                    # Enrutador Express con protección estricta por rol
├── server.js                         # Servidor Express principal (local y serverless)
├── vercel.json                       # Configuración de rutas y reescrituras para Vercel
├── .env.example                      # Plantilla de variables de entorno
├── .env                              # Configuración local preconfigurada
├── package.json                      # Dependencias y scripts (start, dev, seed, test, desktop)
└── README.md                         # Documentación técnica completa
```

---

## 👥 Credenciales de Acceso de Demostración

| Rol | Usuario | Contraseña | ¿Cómo ingresar en el Login? | Alcance |
| :--- | :--- | :--- | :--- | :--- |
| **Administrador** | `admin` | `admin123` | Seleccionar pestaña **`Administrador`** | Control total de inventario, trabajadores, administradores, plantilla Caracas y desincorporación. |
| **Trabajador** | `trabajador1` | `trabajador123` | Seleccionar pestaña **`Trabajador`** | Escaneo QR, inventario, alta de bienes, edición consciente y gestión de perfil propio. |
| **Root (Superusuario)** | `root` | `root1234` | Seleccionar pestaña **`Administrador`** *(Oculto en UI)* | Auditoría de seguridad del sistema, registro de horas de actividad y reseteo de administradores. |

---

## 🚀 Puesta en Marcha en Local (Visual Studio Code)

1. Abre la carpeta `bienes-nacionales` en VS Code.
2. Ejecuta la suite de pruebas automatizadas para comprobar el 100% de la operatividad:
   ```bash
   npm test
   ```
3. Inicia el servidor de desarrollo:
   ```bash
   npm start
   # O con recarga en vivo:
   npm run dev
   ```
4. Abre tu navegador en: **`http://localhost:3000`**
