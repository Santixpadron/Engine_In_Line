import { applyTheme, openDb, onDbBlocked, onDbVersionChange } from './data/storage.js';
import { Router } from './components/Router.js';
import { Toast, notify } from './components/Toast.js';
import { ErrorState } from './components/ErrorState.js';
import { PartForm } from './components/PartForm.js';

import { DashboardView } from './views/DashboardView.js';
import { VehiclesView } from './views/VehiclesView.js';
import { VehicleDetailView } from './views/VehicleDetailView.js';
import { ServicesView } from './views/ServicesView.js';
import { ServiceFormView } from './views/ServiceFormView.js';
import { ServiceDetailView } from './views/ServiceDetailView.js';
import { PartsView } from './views/PartsView.js';
import { PartDetailView } from './views/PartDetailView.js';
import { FuelView } from './views/FuelView.js';
import { HistoryView } from './views/HistoryView.js';
import { SettingsView } from './views/SettingsView.js';

function initNavbar() {
 const toggleBtn = document.getElementById('nav-toggle');
 const linksEl = document.getElementById('main-nav-links');
 const setOpen = (open) => {
   linksEl.classList.toggle('is-open', open);
   toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
   toggleBtn.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
   toggleBtn.firstElementChild.textContent = open ? '✕' : '☰';
 };

 toggleBtn.addEventListener('click', () => setOpen(!linksEl.classList.contains('is-open')));
 linksEl.addEventListener('click', (e) => { if (e.target.closest('.nav-link')) setOpen(false); });
 document.addEventListener('keydown', (e) => {
   if (e.key === 'Escape' && linksEl.classList.contains('is-open')) {
     setOpen(false);
     toggleBtn.focus();
   }
 });

 return {
   setActive(navKey) {
     setOpen(false);
     linksEl.querySelectorAll('.nav-link').forEach((link) => {
       const active = link.dataset.nav === navKey;
       link.classList.toggle('is-active', active);
       if (active) link.setAttribute('aria-current', 'page');
       else link.removeAttribute('aria-current');
     });
   }
 };
}

function initOfflineBanner() {
 const root = document.getElementById('offline-banner-root');
 const render = () => {
   root.innerHTML = navigator.onLine
     ? ''
     : '<div class="offline-banner" role="status">Modo sin conexión activo — tus registros se siguen guardando localmente.</div>';
 };
 window.addEventListener('online', render);
 window.addEventListener('offline', render);
 render();
}

function createPwaController() {
 let deferredPrompt = null;
 let waitingWorker = null;
 let swStatus = 'No compatible';
 let refreshing = false;
 const updateRoot = document.getElementById('update-toast-root');
 const emitChange = () => window.dispatchEvent(new CustomEvent('vm:pwa-change'));

 const showUpdateToast = () => {
   updateRoot.innerHTML = `
     <div class="update-toast" role="status">
       <span>Hay una nueva versión disponible. Tus datos locales se conservarán.</span>
       <div class="page-actions">
         <button type="button" class="btn btn-primary btn-sm" data-action="apply-sw">Actualizar</button>
         <button type="button" class="btn btn-ghost btn-sm" data-action="dismiss-sw" aria-label="Descartar aviso"><span aria-hidden="true">✕</span></button>
       </div>
     </div>
   `;
 };

 updateRoot.addEventListener('click', (e) => {
   if (e.target.closest('[data-action="apply-sw"]')) waitingWorker?.postMessage({ type: 'SKIP_WAITING' });
   if (e.target.closest('[data-action="dismiss-sw"]')) updateRoot.innerHTML = '';
 });

 window.addEventListener('beforeinstallprompt', (event) => {
   event.preventDefault();
   deferredPrompt = event;
   emitChange();
 });

 window.addEventListener('appinstalled', () => {
   deferredPrompt = null;
   notify('EngineInShape se instaló correctamente.', 'success');
   emitChange();
 });

 async function initServiceWorker() {
   if (!('serviceWorker' in navigator)) return;
   const isSecure = ['https:'].includes(window.location.protocol) || ['localhost', '127.0.0.1'].includes(window.location.hostname);
   if (!isSecure) {
     swStatus = 'Requiere HTTPS o localhost';
     emitChange();
     return;
   }

   try {
     const reg = await navigator.serviceWorker.register('./sw.js');
     swStatus = reg.active ? 'Activo' : 'Registrando...';
     if (reg.waiting) { waitingWorker = reg.waiting; showUpdateToast(); }

     reg.addEventListener('updatefound', () => {
       const next = reg.installing;
       if (!next) return;
       next.addEventListener('statechange', () => {
         if (next.state === 'installed' && navigator.serviceWorker.controller) {
           waitingWorker = next;
           showUpdateToast();
           emitChange();
         } else if (next.state === 'activated') {
           swStatus = 'Activo';
           emitChange();
         }
       });
     });

     navigator.serviceWorker.addEventListener('controllerchange', () => {
       if (!refreshing) { refreshing = true; window.location.reload(); }
     });
     emitChange();
   } catch {
     swStatus = 'Error al registrar';
     emitChange();
   }
 }

 return {
   initServiceWorker,
   hasInstallPrompt: () => Boolean(deferredPrompt),
   hasUpdateReady: () => Boolean(waitingWorker),
   getSwStatus: () => swStatus,
   async promptInstall() {
     if (!deferredPrompt) return false;
     deferredPrompt.prompt();
     const choice = await deferredPrompt.userChoice;
     deferredPrompt = null;
     emitChange();
     return choice?.outcome === 'accepted';
   },
   applyUpdate() {
     waitingWorker?.postMessage({ type: 'SKIP_WAITING' });
   }
 };
}

function bootstrap() {
 applyTheme();
 const navbar = initNavbar();
 initOfflineBanner();
 const toast = new Toast(document.getElementById('toast-root'));
 const pwaController = createPwaController();
 pwaController.initServiceWorker();

 onDbBlocked((msg) => notify(msg, 'warning', 0));
 onDbVersionChange((msg) => notify(msg, 'warning', 0));
 openDb().catch((err) => notify(err?.message || 'Error al abrir IndexedDB.', 'error', 0));

 const router = new Router(document.getElementById('app-main'), {
   onRouteChange: (navKey) => navbar.setActive(navKey),
   onNotFound: (outlet, badHash) => {
     const errView = new ErrorState(outlet, {
       title: 'Página no encontrada',
       message: `La ruta "${badHash}" no existe en la aplicación.`,
       showHomeLink: true
     });
     errView.mount();
     return errView;
   }
 });

 router
   .register('#dashboard', { title: 'Resumen', navKey: 'dashboard', factory: (el, p, r) => new DashboardView(el, p, r) })
   .register('#vehicles', { title: 'Vehículos', navKey: 'vehicles', factory: (el, p, r) => new VehiclesView(el, p, r) })
   .register('#vehicle/:id', { title: 'Detalle de Vehículo', navKey: 'vehicles', factory: (el, p, r) => new VehicleDetailView(el, p, r) })
   .register('#services', { title: 'Servicios', navKey: 'services', factory: (el, p, r) => new ServicesView(el, p, r) })
   .register('#service/new', { title: 'Nuevo Servicio', navKey: 'services', factory: (el, p, r) => new ServiceFormView(el, p, r) })
   .register('#service/:id/edit', { title: 'Editar Servicio', navKey: 'services', factory: (el, p, r) => new ServiceFormView(el, p, r) })
   .register('#service/:id', { title: 'Detalle de Servicio', navKey: 'services', factory: (el, p, r) => new ServiceDetailView(el, p, r) })
   .register('#parts', { title: 'Repuestos', navKey: 'parts', factory: (el, p, r) => new PartsView(el, p, r) })
   .register('#part/new', { title: 'Nuevo Repuesto', navKey: 'parts', factory: (el, p, r) => new PartForm(el, { mode: 'page', router: r }) })
   .register('#part/:id/edit', { title: 'Editar Repuesto', navKey: 'parts', factory: (el, p, r) => new PartForm(el, { mode: 'page', partId: p.id, router: r }) })
   .register('#part/:id', { title: 'Detalle de Repuesto', navKey: 'parts', factory: (el, p, r) => new PartDetailView(el, p, r) })
   .register('#fuel', { title: 'Combustible', navKey: 'fuel', factory: (el, p, r) => new FuelView(el, p, r) })
   .register('#history', { title: 'Historial', navKey: 'history', factory: (el, p, r) => new HistoryView(el, p, r) })
   .register('#settings', { title: 'Ajustes', navKey: 'settings', factory: (el, p, r) => new SettingsView(el, p, r, { pwaController }) });

 router.start();
 window.__engineInShape = { router, toast };
}

bootstrap();
