/**
 * ==============================================================================
 * SERVICE WORKER LIGERO PARA PWA (service-worker.js)
 * ==============================================================================
 * Diseñado específicamente para una PWA institucional "Online-First":
 * - Permite instalar la aplicación en la pantalla de inicio de teléfonos y computadoras
 *   con un consumo mínimo de almacenamiento.
 * - Estrategia Network-First con fallback a caché: busca siempre la versión más reciente
 *   del servidor. Si no hay conexión a internet, recurre a la caché del App Shell.
 * - En peticiones a la API (/api/*) utiliza estrategia Network-Only en tiempo real.
 * - Limpia agresivamente cachés obsoletas y fuerza activación inmediata (skipWaiting).
 */

const CACHE_NAME = 'bienes-nacionales-shell-v3.3';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/img/logo.png',
  '/img/icon-192.png',
  '/img/icon-512.png',
  '/img/default-avatar.svg'
];

// 1. Instalación del Service Worker: Descarga preliminar y activación inmediata
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    })
  );
});

// 2. Activación y purga total de cachés antiguas
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME) {
            console.log('[SW] Purgando caché obsoleta:', cache);
            return caches.delete(cache);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// 3. Intercepción de peticiones de red
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Las peticiones de API nunca deben servirse desde caché offline
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(event.request).catch(() => {
        return new Response(
          JSON.stringify({
            error: 'Sin Conexión',
            mensaje: 'No hay conexión disponible con el servidor.'
          }),
          {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
          }
        );
      })
    );
    return;
  }

  // Para el App Shell (HTML, CSS, JS, imágenes estáticas): Network-First con fallback a caché
  // Esto garantiza que cualquier cambio visual o funcional se refleje de inmediato en el navegador
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && event.request.method === 'GET') {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseClone));
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(event.request);
      })
  );
});
