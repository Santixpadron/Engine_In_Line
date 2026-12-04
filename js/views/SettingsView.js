import { CURRENCIES, DATE_FORMATS } from '../data/vehicleCatalog.js';
import { getPreferences, setPreference } from '../data/storage.js';
import { getAllVehicles } from '../data/fleetRepository.js';
import { exportBackup, validateBackupPayload, importBackup, clearAllData, seedSampleData } from '../data/backup.js';
import { escapeHtml, formatNumber, todayLocalIso } from '../data/utils.js';
import { ConfirmDialog } from '../components/ConfirmDialog.js';
import { notify } from '../components/Toast.js';

export class SettingsView {
 constructor(container, params, router, { pwaController = null } = {}) {
   this.container = container;
   this.router = router;
   this.pwaController = pwaController;
   this.vehicles = [];
   this.storageInfo = { usage: null, quota: null, persisted: null };
   this.destroyed = false;
   this.activeConfirm = null;

   this._onChange = this._handleChange.bind(this);
   this._onClick = this._handleClick.bind(this);
   this._onPwaChange = () => { if (!this.destroyed) this._renderPwaBox(); };
 }

 async mount() {
   this.container.addEventListener('change', this._onChange);
   this.container.addEventListener('click', this._onClick);
   window.addEventListener('vm:pwa-change', this._onPwaChange);
   await this._refreshData();
 }

 async _refreshData() {
   try { this.vehicles = await getAllVehicles(); } catch { this.vehicles = []; }
   await this._readStorageEstimate();
   if (!this.destroyed) this._render();
 }

 async _readStorageEstimate() {
   if (!navigator.storage) { this.storageInfo = { usage: null, quota: null, persisted: null }; return; }
   try {
     const est = typeof navigator.storage.estimate === 'function' ? await navigator.storage.estimate() : {};
     const persisted = typeof navigator.storage.persisted === 'function' ? await navigator.storage.persisted() : null;
     this.storageInfo = { usage: est.usage ?? null, quota: est.quota ?? null, persisted };
   } catch {
     this.storageInfo = { usage: null, quota: null, persisted: null };
   }
 }

 _formatBytes(bytes) {
   if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return 'No disponible';
   if (bytes < 1024) return `${bytes} B`;
   if (bytes < 1024 * 1024) return `${formatNumber(bytes / 1024, 1)} KB`;
   return `${formatNumber(bytes / (1024 * 1024), 2)} MB`;
 }

 _renderPwaBox() {
   const root = this.container.querySelector('#settings-pwa-root');
   if (!root) return;

   const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
   const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
   const canInstall = Boolean(this.pwaController?.hasInstallPrompt());
   const swStatus = this.pwaController?.getSwStatus() || 'No registrado';
   const hasUpdate = Boolean(this.pwaController?.hasUpdateReady());

   let msg = '<p class="text-muted">En HTTPS o localhost podrás instalar la app desde la barra de direcciones cuando el navegador la marque lista.</p>';
   if (isStandalone) msg = '<p class="text-muted">La aplicación ya está instalada en modo independiente.</p>';
   else if (canInstall) {
     msg = `
       <p class="text-muted">Instala EngineInShape para abrirlo como aplicación y usarlo sin conexión.</p>
       <div><button type="button" class="btn btn-primary" data-action="install-pwa">Instalar aplicación</button></div>
     `;
   } else if (isIos) {
     msg = '<p class="text-muted">En Safari para iOS: pulsa <strong>Compartir</strong> y elige <strong>«Agregar a pantalla de inicio»</strong>.</p>';
   }

   root.innerHTML = `
     <div class="stack" style="gap: 0.75rem;">
       <div class="record-badges">
         <span class="badge badge-info">Service Worker: ${escapeHtml(swStatus)}</span>
         ${hasUpdate ? '<span class="badge badge-warning">Actualización lista</span>' : ''}
       </div>
       ${msg}
       ${hasUpdate ? '<div><button type="button" class="btn btn-secondary btn-sm" data-action="apply-update">Aplicar actualización</button></div>' : ''}
     </div>
   `;
 }

 _render() {
   const prefs = getPreferences();
   const pct = this.storageInfo.usage !== null && this.storageInfo.quota > 0
     ? Math.min(100, (this.storageInfo.usage / this.storageInfo.quota) * 100)
     : 0;

   this.container.innerHTML = `
     <div class="page-header">
       <div class="page-title-group">
         <h1>Ajustes</h1>
         <p class="page-subtitle">Preferencias de visualización, respaldo JSON, almacenamiento y PWA.</p>
       </div>
     </div>

     <div class="settings-grid">
       <section class="card">
         <div class="card-header"><h2>Preferencias</h2></div>
         <div class="card-body stack">
           <div class="form-group">
             <label class="form-label" for="pref-theme">Tema de interfaz</label>
             <select id="pref-theme" name="theme" class="form-control">
               <option value="light" ${prefs.theme === 'light' ? 'selected' : ''}>Claro</option>
               <option value="dark" ${prefs.theme === 'dark' ? 'selected' : ''}>Oscuro</option>
             </select>
           </div>
           <div class="form-group">
             <label class="form-label" for="pref-unit">Unidad de distancia</label>
             <select id="pref-unit" name="distanceUnit" class="form-control">
               <option value="km" ${prefs.distanceUnit === 'km' ? 'selected' : ''}>Kilómetros (km)</option>
               <option value="mi" ${prefs.distanceUnit === 'mi' ? 'selected' : ''}>Millas (mi)</option>
             </select>
             <span class="form-hint">Se almacena siempre en km; solo afecta presentación y captura.</span>
           </div>
           <div class="form-group">
             <label class="form-label" for="pref-currency">Moneda</label>
             <select id="pref-currency" name="currency" class="form-control">
               ${CURRENCIES.map((c) => `<option value="${escapeHtml(c.code)}" ${prefs.currency === c.code ? 'selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}
             </select>
             <span class="form-hint">Solo presentación; no convierte importes históricos.</span>
           </div>
           <div class="form-group">
             <label class="form-label" for="pref-dateformat">Formato de fecha</label>
             <select id="pref-dateformat" name="dateFormat" class="form-control">
               ${DATE_FORMATS.map((d) => `<option value="${escapeHtml(d.value)}" ${prefs.dateFormat === d.value ? 'selected' : ''}>${escapeHtml(d.label)}</option>`).join('')}
             </select>
           </div>
           <div class="form-group">
             <label class="form-label" for="pref-vehicle">Vehículo por defecto</label>
             <select id="pref-vehicle" name="defaultVehicleId" class="form-control">
               <option value="all" ${prefs.defaultVehicleId === 'all' ? 'selected' : ''}>Todos los vehículos</option>
               ${this.vehicles.map((v) => `<option value="${v.id}" ${Number(prefs.defaultVehicleId) === v.id ? 'selected' : ''}>${escapeHtml(v.alias)}${v.active ? '' : ' (Archivado)'}</option>`).join('')}
             </select>
           </div>
         </div>
       </section>

       <section class="card">
         <div class="card-header"><h2>Respaldo y restauración</h2></div>
         <div class="card-body stack">
           <p class="text-muted" style="margin:0;">Exporta todas las entidades a JSON o importa un respaldo validado en una única transacción.</p>
           <div class="page-actions">
             <button type="button" class="btn btn-primary" data-action="export-backup">Exportar respaldo (.json)</button>
             <label class="btn btn-secondary" for="import-backup-input">
               Importar respaldo
               <input id="import-backup-input" type="file" accept="application/json,.json" class="sr-only" />
             </label>
           </div>
           <div id="import-error-root"></div>
           <hr style="border:0; border-top:1px solid var(--border); width:100%;" />
           <div>
             <p class="text-muted" style="margin:0 0 0.6rem; font-size:0.88rem;">Datos de demostración para probar KPIs y gráficos:</p>
             <button type="button" class="btn btn-secondary btn-sm" data-action="seed-sample">Cargar datos de ejemplo</button>
           </div>
         </div>
       </section>

       <section class="card">
         <div class="card-header"><h2>Almacenamiento local</h2></div>
         <div class="card-body stack">
           <div>
             <div style="display:flex; justify-content:space-between; font-size:0.9rem;">
               <span>Uso estimado:</span>
               <strong class="num">${escapeHtml(this._formatBytes(this.storageInfo.usage))} / ${escapeHtml(this._formatBytes(this.storageInfo.quota))}</strong>
             </div>
             <div class="storage-meter" aria-hidden="true"><div class="storage-bar" style="width:${pct.toFixed(2)}%;"></div></div>
             <p class="form-hint" style="margin:0.25rem 0 0;">
               Persistencia: <strong>${this.storageInfo.persisted === true ? 'Persistente' : (this.storageInfo.persisted === false ? 'Estándar' : 'No soportado')}</strong>
             </p>
           </div>
           <div><button type="button" class="btn btn-secondary btn-sm" data-action="request-persist">Solicitar persistencia</button></div>
         </div>
       </section>

       <section class="card">
         <div class="card-header"><h2>Aplicación instalable (PWA)</h2></div>
         <div class="card-body" id="settings-pwa-root"></div>
       </section>

       <section class="card danger-zone" style="grid-column: 1 / -1;">
         <div class="card-header"><h2 class="text-danger">Zona de peligro</h2></div>
         <div class="card-body" style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:1rem;">
           <div>
             <strong>Eliminar todos los datos locales</strong>
             <p class="text-muted" style="margin:0.2rem 0 0; font-size:0.9rem;">Borra permanentemente todos los registros de IndexedDB.</p>
           </div>
           <button type="button" class="btn btn-danger" data-action="clear-all">Eliminar todos los datos</button>
         </div>
       </section>
     </div>
   `;
   this._renderPwaBox();
 }

 async _handleChange(event) {
   const t = event.target;
   if (t.id === 'import-backup-input') {
     const file = t.files?.[0];
     t.value = '';
     if (file) await this._handleImportFile(file);
     return;
   }
   if (!t.name) return;
   if (t.name === 'defaultVehicleId') {
     const val = t.value === 'all' ? 'all' : Number(t.value);
     setPreference('defaultVehicleId', val);
     setPreference('lastDashboardVehicleId', val);
   } else {
     setPreference(t.name, t.value);
   }
   notify('Preferencia guardada.', 'success');
 }

 async _handleExport() {
   try {
     const backup = await exportBackup();
     const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
     const url = URL.createObjectURL(blob);
     const a = document.createElement('a');
     a.href = url;
     a.download = `respaldo-vehiculos-${todayLocalIso()}.json`;
     document.body.appendChild(a);
     a.click();
     a.remove();
     URL.revokeObjectURL(url);
     notify('Respaldo JSON exportado.', 'success');
   } catch (err) { notify(err?.message || 'Error al exportar.', 'error'); }
 }

 async _handleImportFile(file) {
   const errRoot = this.container.querySelector('#import-error-root');
   if (errRoot) errRoot.innerHTML = '';

   let payload;
   try { payload = JSON.parse(await file.text()); } catch {
     if (errRoot) errRoot.innerHTML = '<div class="alert alert-danger">El archivo no contiene JSON válido.</div>';
     notify('Archivo JSON inválido.', 'error');
     return;
   }

   const check = validateBackupPayload(payload);
   if (!check.valid) {
     if (errRoot) errRoot.innerHTML = `<div class="alert alert-danger">${escapeHtml(check.error)}</div>`;
     notify('Respaldo rechazado por errores de validación.', 'error');
     return;
   }

   const s = check.summary;
   this.activeConfirm?.destroy();
   this.activeConfirm = new ConfirmDialog({
     title: 'Confirmar importación de respaldo',
     message: 'Se reemplazarán los datos actuales en una única transacción con:',
     impactItems: [`${s.vehicles} vehículo(s)`, `${s.services} servicio(s)`, `${s.parts} repuesto(s)`, `${s.fuelLogs} carga(s)`],
     checkboxLabel: s.hasPreferences ? 'Aplicar también las preferencias del respaldo' : '',
     confirmText: 'Reemplazar e importar',
     danger: true
   });
   const { confirmed, checked } = await this.activeConfirm.open();
   if (!confirmed || this.destroyed) return;

   try {
     await importBackup(payload, { applyPreferences: checked });
     notify('Respaldo restaurado correctamente.', 'success');
     await this._refreshData();
   } catch (err) { notify(err?.message || 'Error al importar.', 'error'); }
 }

 async _handleSeedSample() {
   this.activeConfirm?.destroy();
   this.activeConfirm = new ConfirmDialog({
     title: 'Cargar datos de ejemplo',
     message: 'Se reemplazarán los datos actuales por datos de demostración.',
     confirmText: 'Cargar ejemplo',
     danger: false
   });
   const { confirmed } = await this.activeConfirm.open();
   if (!confirmed || this.destroyed) return;
   try { await seedSampleData(); notify('Datos de ejemplo cargados.', 'success'); await this._refreshData(); }
   catch (err) { notify(err?.message || 'Error al cargar datos.', 'error'); }
 }

 async _handleRequestPersist() {
   if (!navigator.storage?.persist) { notify('navigator.storage.persist() no está soportado.', 'warning'); return; }
   try {
     const ok = await navigator.storage.persist();
     notify(ok ? 'Almacenamiento persistente concedido.' : 'El navegador no concedió persistencia.', ok ? 'success' : 'info');
     await this._refreshData();
   } catch { notify('No se pudo solicitar persistencia.', 'error'); }
 }

 async _handleClearAll() {
   this.activeConfirm?.destroy();
   this.activeConfirm = new ConfirmDialog({
     title: 'Eliminar todos los datos',
     message: 'Se vaciarán todas las colecciones de IndexedDB de forma irreversible.',
     impactItems: ['Vehículos', 'Servicios y tareas', 'Repuestos', 'Cargas de combustible'],
     requireKeyword: 'ELIMINAR',
     confirmText: 'Borrar todo',
     danger: true
   });
   const { confirmed } = await this.activeConfirm.open();
   if (!confirmed || this.destroyed) return;
   try {
     await clearAllData();
     setPreference('defaultVehicleId', 'all');
     setPreference('lastDashboardVehicleId', 'all');
     notify('Todos los datos locales fueron eliminados.', 'success');
     await this._refreshData();
   } catch (err) { notify(err?.message || 'Error al eliminar los datos.', 'error'); }
 }

 async _handleClick(event) {
   const btn = event.target.closest('button[data-action]');
   if (!btn) return;
   const a = btn.dataset.action;
   if (a === 'export-backup') this._handleExport();
   if (a === 'seed-sample') this._handleSeedSample();
   if (a === 'request-persist') this._handleRequestPersist();
   if (a === 'clear-all') this._handleClearAll();
   if (a === 'install-pwa') { await this.pwaController?.promptInstall(); this._renderPwaBox(); }
   if (a === 'apply-update') this.pwaController?.applyUpdate();
 }

 destroy() {
   this.destroyed = true;
   this.container.removeEventListener('change', this._onChange);
   this.container.removeEventListener('click', this._onClick);
   window.removeEventListener('vm:pwa-change', this._onPwaChange);
   this.activeConfirm?.destroy();
   this.container.innerHTML = '';
 }
}
