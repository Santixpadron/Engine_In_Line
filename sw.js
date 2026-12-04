const CACHE_NAME = 'engineinshape-shell-v1.0.0';

const APP_SHELL_ASSETS = [
 './',
 './index.html',
 './manifest.webmanifest',
 './lib/chart.umd.min.js',
 './css/base.css',
 './css/components.css',
 './css/views.css',
 './assets/icons/icon-192.svg',
 './assets/icons/icon-192.png',
 './assets/icons/icon-512.png',
 './assets/vehicles/sedan.svg',
 './assets/vehicles/hatchback.svg',
 './assets/vehicles/suv.svg',
 './assets/vehicles/pickup.svg',
 './assets/vehicles/van.svg',
 './assets/vehicles/motorcycle.svg',
 './assets/vehicles/sports.svg',
 './js/app.js',
 './js/data/vehicleCatalog.js',
 './js/data/storage.js',
 './js/data/utils.js',
 './js/data/backup.js',
 './js/data/fleetRepository.js',
 './js/data/maintenanceRepository.js',
 './js/data/metrics.js',
 './js/components/Router.js',
 './js/components/Modal.js',
 './js/components/ConfirmDialog.js',
 './js/components/Toast.js',
 './js/components/VehicleCard.js',
 './js/components/VehicleForm.js',
 './js/components/FuelForm.js',
 './js/components/LoadingState.js',
 './js/components/EmptyState.js',
 './js/components/ErrorState.js',
 './js/components/FilterBar.js',
 './js/components/ChartCard.js',
 './js/components/PartForm.js',
 './js/views/VehiclesView.js',
 './js/views/VehicleDetailView.js',
 './js/views/FuelView.js',
 './js/views/SettingsView.js',
 './js/views/DashboardView.js',
 './js/views/ServicesView.js',
 './js/views/ServiceFormView.js',
 './js/views/ServiceDetailView.js',
 './js/views/PartsView.js',
 './js/views/PartDetailView.js',
 './js/views/HistoryView.js'
];

self.addEventListener('install', (event) => {
 event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_ASSETS)));
});

self.addEventListener('activate', (event) => {
 event.waitUntil(
   caches.keys()
     .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
     .then(() => self.clients.claim())
 );
});

self.addEventListener('message', (event) => {
 if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
 const { request } = event;
 if (request.method !== 'GET') return;
 if (new URL(request.url).origin !== self.location.origin) return;

 event.respondWith(
   caches.match(request).then((cached) => {
     if (cached) return cached;
     return fetch(request)
       .then((res) => {
         if (res && res.status === 200 && res.type === 'basic') {
           const copy = res.clone();
           caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
         }
         return res;
       })
       .catch(() => (
         request.mode === 'navigate'
           ? caches.match('./index.html')
           : new Response('Sin conexión', { status: 503, statusText: 'Offline' })
       ));
   })
 );
});
