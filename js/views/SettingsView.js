import { CURRENCIES, DATE_FORMATS } from '../data/vehicleCatalog.js';
import { getAllVehicles } from '../repositories/vehicleRepository.js';
import { getPreferences, setPreference } from '../storage/preferences.js';
import {
  exportBackup,
  validateBackupPayload,
  importBackup,
  clearAllData,
  seedSampleData
} from '../storage/backup.js';
import { escapeHtml, formatNumber, todayLocalIso } from '../utils/format.js';
import { ConfirmDialog } from '../components/common/ConfirmDialog.js';
import { notify } from '../components/common/Toast.js';
import { InstallPrompt } from '../components/pwa/InstallPrompt.js';

export class SettingsView {
  constructor(container, params, router, { pwaController = null } = {}) {
    this.container = container;
    this.router = router;
    this.pwaController = pwaController;
    this.vehicles = [];
    this.storageInfo = { usage: null, quota: null, persisted: null };
    this.destroyed = false;

    this.installPrompt = null;
    this.activeConfirm = null;

    this._onChange = this._handleChange.bind(this);
    this._onClick = this._handleClick.bind(this);
  }

  async mount() {
    this.container.addEventListener('change', this._onChange);
    this.container.addEventListener('click', this._onClick);
    await this._refreshData();
  }

  async _refreshData() {
    try {
      this.vehicles = await getAllVehicles();
    } catch {
      this.vehicles = [];
    }
    await this._readStorageEstimate();
    if (!this.destroyed) this._render();
  }

  async _readStorageEstimate() {
    if (!navigator.storage) {
      this.storageInfo = { usage: null, quota: null, persisted: null };
      return;
    }
    try {
      const estimate = typeof navigator.storage.estimate === 'function'
        ? await navigator.storage.estimate()
        : {};
      const persisted = typeof navigator.storage.persisted === 'function'
        ? await navigator.storage.persisted()
        : null;
      this.storageInfo = {
        usage: estimate.usage ?? null,
        quota: estimate.quota ?? null,
        persisted
      };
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

  _render() {
    this.installPrompt?.destroy();
    const prefs = getPreferences();

    const usagePct =
      this.storageInfo.usage !== null && this.storageInfo.quota > 0
        ? Math.min(100, (this.storageInfo.usage / this.storageInfo.quota) * 100)
        : 0;

    this.container.innerHTML = `
      <div class="page-header">
        <div class="page-title-group">
          <h1>Ajustes</h1>
          <p class="page-subtitle">Preferencias de visualización, respaldo JSON, almacenamiento y aplicación PWA.</p>
        </div>
      </div>

      <div class="settings-grid">
        <section class="card">
          <div class="card-header">
            <h2>Preferencias</h2>
          </div>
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
              <span class="form-hint">Los datos se almacenan siempre en km; solo cambia la presentación y captura.</span>
            </div>

            <div class="form-group">
              <label class="form-label" for="pref-currency">Moneda</label>
              <select id="pref-currency" name="currency" class="form-control">
                ${CURRENCIES.map((c) => `
                  <option value="${escapeHtml(c.code)}" ${prefs.currency === c.code ? 'selected' : ''}>
                    ${escapeHtml(c.label)}
                  </option>
                `).join('')}
              </select>
              <span class="form-hint">Preferencia de presentación; no convierte importes históricos.</span>
            </div>

            <div class="form-group">
              <label class="form-label" for="pref-dateformat">Formato de fecha</label>
              <select id="pref-dateformat" name="dateFormat" class="form-control">
                ${DATE_FORMATS.map((d) => `
                  <option value="${escapeHtml(d.value)}" ${prefs.dateFormat === d.value ? 'selected' : ''}>
                    ${escapeHtml(d.label)}
                  </option>
                `).join('')}
              </select>
            </div>

            <div class="form-group">
              <label class="form-label" for="pref-vehicle">Vehículo seleccionado por defecto</label>
              <select id="pref-vehicle" name="defaultVehicleId" class="form-control">
                <option value="all" ${prefs.defaultVehicleId === 'all' ? 'selected' : ''}>Todos los vehículos</option>
                ${this.vehicles.map((v) => `
                  <option value="${v.id}" ${Number(prefs.defaultVehicleId) === v.id ? 'selected' : ''}>
                    ${escapeHtml(v.alias)}${v.active ? '' : ' (Archivado)'}
                  </option>
                `).join('')}
              </select>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h2>Respaldo y restauración</h2>
          </div>
          <div class="card-body stack">
            <p class="text-muted" style="margin: 0;">
              Exporta todas tus entidades y preferencias en un archivo JSON o importa un respaldo validado en una sola transacción.
            </p>
            <div class="page-actions">
              <button type="button" class="btn btn-primary" data-action="export-backup">
                Exportar respaldo (.json)
              </button>
              <label class="btn btn-secondary" for="import-backup-input">
                Importar respaldo
                <input id="import-backup-input" type="file" accept="application/json,.json" class="sr-only" />
              </label>
            </div>
            <div id="import-error-root"></div>
            <hr style="border: 0; border-top: 1px solid var(--border); width: 100%;" />
            <div>
              <p class="text-muted" style="margin: 0 0 0.6rem; font-size: 0.88rem;">
                ¿Quieres probar el Resumen y los gráficos rápidamente?
              </p>
              <button type="button" class="btn btn-secondary btn-sm" data-action="seed-sample">
                Cargar datos de ejemplo
              </button>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h2>Almacenamiento local</h2>
          </div>
          <div class="card-body stack">
            <div>
              <div style="display:flex; justify-content:space-between; font-size:0.9rem;">
                <span>Uso estimado:</span>
                <strong class="num">${escapeHtml(this._formatBytes(this.storageInfo.usage))} / ${escapeHtml(this._formatBytes(this.storageInfo.quota))}</strong>
              </div>
              <div class="storage-meter" aria-hidden="true">
                <div class="storage-bar" style="width: ${usagePct.toFixed(2)}%;"></div>
              </div>
              <p class="form-hint" style="margin: 0.25rem 0 0;">
                Estado de persistencia:
                <strong>
                  ${this.storageInfo.persisted === true ? 'Persistente (protegido)' : (this.storageInfo.persisted === false ? 'Estándar (puede limpiarse si falta espacio)' : 'No soportado')}
                </strong>
              </p>
            </div>
            <div>
              <button type="button" class="btn btn-secondary btn-sm" data-action="request-persist">
                Solicitar almacenamiento persistente
              </button>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h2>Aplicación instalable (PWA)</h2>
          </div>
          <div class="card-body" id="settings-pwa-root"></div>
        </section>

        <section class="card danger-zone" style="grid-column: 1 / -1;">
          <div class="card-header">
            <h2 class="text-danger">Zona de peligro</h2>
          </div>
          <div class="card-body" style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:1rem;">
            <div>
              <strong>Eliminar todos los datos locales</strong>
              <p class="text-muted" style="margin: 0.2rem 0 0; font-size: 0.9rem;">
                Borra permanentemente todos los vehículos, servicios, repuestos y cargas de IndexedDB. Exporta un respaldo antes si deseas conservarlos.
              </p>
            </div>
            <button type="button" class="btn btn-danger" data-action="clear-all">
              Eliminar todos los datos
            </button>
          </div>
        </section>
      </div>
    `;

    const pwaRoot = this.container.querySelector('#settings-pwa-root');
    this.installPrompt = new InstallPrompt(pwaRoot, { pwaController: this.pwaController });
    this.installPrompt.mount();
  }

  async _handleChange(event) {
    const target = event.target;

    if (target.id === 'import-backup-input') {
      const file = target.files?.[0];
      target.value = '';
      if (file) await this._handleImportFile(file);
      return;
    }

    if (!target.name) return;
    if (target.name === 'defaultVehicleId') {
      const val = target.value === 'all' ? 'all' : Number(target.value);
      setPreference('defaultVehicleId', val);
      setPreference('lastDashboardVehicleId', val);
      notify('Vehículo por defecto actualizado.', 'success');
      return;
    }

    setPreference(target.name, target.value);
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
      notify('Respaldo JSON exportado correctamente.', 'success');
    } catch (err) {
      notify(err?.message || 'Error al exportar el respaldo.', 'error');
    }
  }

  async _handleImportFile(file) {
    const errRoot = this.container.querySelector('#import-error-root');
    if (errRoot) errRoot.innerHTML = '';

    let payload;
    try {
      payload = JSON.parse(await file.text());
    } catch {
      if (errRoot) {
        errRoot.innerHTML = `<div class="alert alert-danger">El archivo seleccionado no es un JSON válido.</div>`;
      }
      notify('Archivo JSON inválido.', 'error');
      return;
    }

    const validation = validateBackupPayload(payload);
    if (!validation.valid) {
      if (errRoot) {
        errRoot.innerHTML = `<div class="alert alert-danger">${escapeHtml(validation.error)}</div>`;
      }
      notify('El respaldo fue rechazado por errores de validación.', 'error');
      return;
    }

    const s = validation.summary;
    this.activeConfirm?.destroy();
    this.activeConfirm = new ConfirmDialog({
      title: 'Confirmar importación de respaldo',
      message: 'Se reemplazarán todos los datos actuales en una única transacción con el siguiente contenido:',
      impactItems: [
        `${s.vehicles} vehículo(s)`,
        `${s.services} servicio(s)`,
        `${s.parts} repuesto(s)`,
        `${s.fuelLogs} carga(s) de combustible`
      ],
      checkboxLabel: s.hasPreferences ? 'Aplicar también las preferencias del archivo (tema, unidad, moneda)' : '',
      confirmText: 'Reemplazar e importar',
      danger: true
    });

    const { confirmed, checked } = await this.activeConfirm.open();
    if (!confirmed || this.destroyed) return;

    try {
      await importBackup(payload, { applyPreferences: checked });
      notify('Respaldo importado y restaurado correctamente.', 'success');
      await this._refreshData();
    } catch (err) {
      notify(err?.message || 'No se pudo importar el respaldo.', 'error');
    }
  }

  async _handleSeedSample() {
    this.activeConfirm?.destroy();
    this.activeConfirm = new ConfirmDialog({
      title: 'Cargar datos de ejemplo',
      message: 'Esto reemplazará los datos actuales con 2 vehículos, servicios, repuestos y cargas de demostración.',
      confirmText: 'Cargar datos de ejemplo',
      danger: false
    });
    const { confirmed } = await this.activeConfirm.open();
    if (!confirmed || this.destroyed) return;

    try {
      await seedSampleData();
      notify('Datos de ejemplo cargados.', 'success');
      await this._refreshData();
    } catch (err) {
      notify(err?.message || 'Error al cargar datos de ejemplo.', 'error');
    }
  }

  async _handleRequestPersist() {
    if (!navigator.storage || typeof navigator.storage.persist !== 'function') {
      notify('Este navegador no soporta navigator.storage.persist().', 'warning');
      return;
    }
    try {
      const granted = await navigator.storage.persist();
      notify(
        granted
          ? 'Almacenamiento persistente concedido.'
          : 'El navegador no concedió persistencia automática en este momento.',
        granted ? 'success' : 'info'
      );
      await this._refreshData();
    } catch {
      notify('No se pudo solicitar almacenamiento persistente.', 'error');
    }
  }

  async _handleClearAll() {
    this.activeConfirm?.destroy();
    this.activeConfirm = new ConfirmDialog({
      title: 'Eliminar todos los datos',
      message: 'Se vaciarán todas las tablas de IndexedDB. Esta operación no se puede deshacer.',
      impactItems: [
        'Todos los vehículos registrados',
        'Todos los servicios y tareas',
        'Todos los repuestos',
        'Todas las cargas de combustible'
      ],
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
    } catch (err) {
      notify(err?.message || 'Error al eliminar los datos.', 'error');
    }
  }

  _handleClick(event) {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'export-backup') this._handleExport();
    if (action === 'seed-sample') this._handleSeedSample();
    if (action === 'request-persist') this._handleRequestPersist();
    if (action === 'clear-all') this._handleClearAll();
  }

  destroy() {
    this.destroyed = true;
    this.container.removeEventListener('change', this._onChange);
    this.container.removeEventListener('click', this._onClick);
    this.installPrompt?.destroy();
    this.activeConfirm?.destroy();
    this.container.innerHTML = '';
  }
}