import { getPreference } from '../data/storage.js';
import { getAllVehicles, getAllFuelLogs, createFuelLog, updateFuelLog, deleteFuelLog } from '../data/fleetRepository.js';
import { calculateFuelPeriodSummary } from '../data/metrics.js';
import { escapeHtml, formatCurrency, formatDate, formatDistance, formatEfficiency, formatNumber } from '../data/utils.js';
import { LoadingState } from '../components/LoadingState.js';
import { EmptyState } from '../components/EmptyState.js';
import { ErrorState } from '../components/ErrorState.js';
import { FilterBar } from '../components/FilterBar.js';
import { Modal } from '../components/Modal.js';
import { ConfirmDialog } from '../components/ConfirmDialog.js';
import { notify } from '../components/Toast.js';
import { FuelForm } from '../components/FuelForm.js';

const BATCH_SIZE = 50;

export class FuelView {
 constructor(container, params, router) {
   this.container = container;
   this.router = router;
   this.vehicles = [];
   this.fuelLogs = [];
   this.filters = { vehicleId: 'all', dateFrom: '', dateTo: '' };
   this.visibleCount = BATCH_SIZE;
   this.destroyed = false;

   this.filterBar = null;
   this.stateComponent = null;
   this.activeModal = null;
   this.activeConfirm = null;
   this._onClick = this._handleClick.bind(this);
 }

 async mount() {
   this.container.addEventListener('click', this._onClick);
   this.container.innerHTML = `
     <div class="page-header">
       <div class="page-title-group">
         <h1>Combustible</h1>
         <p class="page-subtitle">Registra cargas y calcula el rendimiento real tanque a tanque.</p>
       </div>
       <div class="page-actions">
         <button type="button" class="btn btn-primary" data-action="new-fuel">+ Registrar carga</button>
       </div>
     </div>
     <div id="fuel-filter-root"></div>
     <div id="fuel-summary-root"></div>
     <div id="fuel-content-root"></div>
     <div id="fuel-more-root"></div>
   `;

   this.filterBar = new FilterBar(this.container.querySelector('#fuel-filter-root'), {
     fields: this._buildFields(),
     values: this.filters,
     onChange: (next) => { this.filters = next; this.visibleCount = BATCH_SIZE; this._renderContent(); }
   });
   this.filterBar.mount();
   await this._loadData();
 }

 _buildFields() {
   return [
     {
       name: 'vehicleId', label: 'Vehículo', type: 'select', defaultValue: 'all',
       options: [
         { value: 'all', label: 'Todos los vehículos' },
         ...this.vehicles.map((v) => ({ value: String(v.id), label: v.active ? v.alias : `${v.alias} (Archivado)` }))
       ]
     },
     { name: 'dateFrom', label: 'Desde', type: 'date', defaultValue: '' },
     { name: 'dateTo', label: 'Hasta', type: 'date', defaultValue: '' }
   ];
 }

 async _loadData() {
   const contentRoot = this.container.querySelector('#fuel-content-root');
   this._clearState();
   this.stateComponent = new LoadingState(contentRoot, { message: 'Cargando cargas de combustible...' });
   this.stateComponent.mount();

   try {
     const [vehicles, fuelLogs] = await Promise.all([getAllVehicles(), getAllFuelLogs()]);
     if (this.destroyed) return;
     this.vehicles = vehicles;
     this.fuelLogs = fuelLogs;
     this.filterBar.updateFields(this._buildFields(), this.filters);
     this._renderContent();
   } catch (err) {
     if (this.destroyed) return;
     this._clearState();
     this.stateComponent = new ErrorState(contentRoot, {
       title: 'Error al cargar combustible',
       message: err?.message || 'No se pudieron leer las cargas.',
       onRetry: () => this._loadData()
     });
     this.stateComponent.mount();
   }
 }

 _getFiltered() {
   return this.fuelLogs.filter((log) => {
     if (this.filters.vehicleId !== 'all' && log.vehicleId !== Number(this.filters.vehicleId)) return false;
     const ymd = String(log.date || '').slice(0, 10);
     if (this.filters.dateFrom && ymd < this.filters.dateFrom) return false;
     if (this.filters.dateTo && ymd > this.filters.dateTo) return false;
     return true;
   });
 }

 _renderContent() {
   const summaryRoot = this.container.querySelector('#fuel-summary-root');
   const contentRoot = this.container.querySelector('#fuel-content-root');
   const moreRoot = this.container.querySelector('#fuel-more-root');
   this._clearState();
   moreRoot.innerHTML = '';

   const activeVehicles = this.vehicles.filter((v) => v.active);
   const filtered = this._getFiltered();
   const summary = calculateFuelPeriodSummary(filtered, this.fuelLogs);
   const unit = getPreference('distanceUnit');

   summaryRoot.innerHTML = `
     <section class="kpi-grid" aria-label="Totales de combustible del período">
       <div class="card kpi-card is-highlight"><span class="kpi-label">Gasto total</span><span class="kpi-value num">${escapeHtml(formatCurrency(summary.totalCost))}</span><span class="kpi-sub">${summary.count} carga(s)</span></div>
       <div class="card kpi-card"><span class="kpi-label">Litros totales</span><span class="kpi-value num">${escapeHtml(formatNumber(summary.totalLiters, 2))} L</span><span class="kpi-sub">Llenas y parciales</span></div>
       <div class="card kpi-card"><span class="kpi-label">Rendimiento promedio</span><span class="kpi-value num">${escapeHtml(formatEfficiency(summary.averageEfficiency, unit))}</span><span class="kpi-sub">Método tanque a tanque</span></div>
     </section>
   `;

   if (this.vehicles.length === 0) {
     this.stateComponent = new EmptyState(contentRoot, {
       icon: '⛽', title: 'Primero agrega un vehículo',
       message: 'Necesitas al menos un vehículo activo para registrar cargas.',
       actionLabel: 'Ir a Vehículos', actionHref: '#vehicles'
     });
     this.stateComponent.mount();
     return;
   }

   if (filtered.length === 0) {
     this.stateComponent = new EmptyState(contentRoot, {
       icon: '⛽',
       title: this.fuelLogs.length === 0 ? 'Sin cargas registradas' : 'Sin resultados',
       message: this.fuelLogs.length === 0 ? 'Registra dos cargas con tanque lleno para calcular el rendimiento.' : 'No hay cargas para los filtros actuales.',
       actionLabel: this.fuelLogs.length === 0 && activeVehicles.length > 0 ? 'Registrar carga' : '',
       onAction: () => this._openFormModal(null)
     });
     this.stateComponent.mount();
     return;
   }

   const vMap = new Map(this.vehicles.map((v) => [v.id, v]));
   const shown = filtered.slice(0, this.visibleCount);

   contentRoot.innerHTML = `
     <div class="card table-wrap">
       <table class="responsive-table">
         <thead>
           <tr>
             <th>Fecha</th><th>Vehículo</th><th>Odómetro</th><th>Litros</th>
             <th>Precio/L</th><th>Total</th><th>Tipo</th><th>Rendimiento</th>
             <th>Estación</th><th style="text-align: right;">Acciones</th>
           </tr>
         </thead>
         <tbody>
           ${shown.map((log) => {
             const v = vMap.get(log.vehicleId);
             const eff = summary.byLogId.get(log.id)?.efficiency ?? null;
             return `
               <tr>
                 <td data-label="Fecha">${escapeHtml(formatDate(log.date, { includeTime: true }))}</td>
                 <td data-label="Vehículo">${v ? `<a href="#vehicle/${v.id}">${escapeHtml(v.alias)}</a>` : '—'}</td>
                 <td data-label="Odómetro" class="num">${escapeHtml(formatDistance(log.odometer, unit))}</td>
                 <td data-label="Litros" class="num">${escapeHtml(formatNumber(log.liters, 2))} L</td>
                 <td data-label="Precio/L" class="num">${escapeHtml(formatCurrency(log.pricePerLiter))}</td>
                 <td data-label="Total" class="num"><strong>${escapeHtml(formatCurrency(log.totalCost))}</strong></td>
                 <td data-label="Tipo"><span class="badge ${log.fullTank ? 'badge-success' : 'badge-warning'}">${log.fullTank ? 'Tanque lleno' : 'Parcial'}</span></td>
                 <td data-label="Rendimiento" class="num">${escapeHtml(formatEfficiency(eff, unit))}</td>
                 <td data-label="Estación">
                   ${log.station ? escapeHtml(log.station) : '<span class="text-muted">—</span>'}
                   ${log.notes ? `<div class="text-muted" style="font-size:0.78rem;">${escapeHtml(log.notes)}</div>` : ''}
                 </td>
                 <td data-label="Acciones" class="cell-actions">
                   <button type="button" class="btn btn-secondary btn-sm" data-action="edit-fuel" data-id="${log.id}">Editar</button>
                   <button type="button" class="btn btn-ghost btn-sm text-danger" data-action="delete-fuel" data-id="${log.id}">Eliminar</button>
                 </td>
               </tr>
             `;
           }).join('')}
         </tbody>
       </table>
     </div>
   `;

   if (filtered.length > shown.length) {
     moreRoot.innerHTML = `
       <div class="load-more-bar">
         <span class="text-muted num">Mostrando ${shown.length} de ${filtered.length} cargas</span>
         <button type="button" class="btn btn-secondary btn-sm" data-action="load-more">Cargar más</button>
       </div>
     `;
   }
 }

 _openFormModal(log = null) {
   const actives = this.vehicles.filter((v) => v.active);
   if (!log && actives.length === 0) { notify('Agrega o reactiva un vehículo primero.', 'warning'); return; }

   this.activeModal?.destroy();
   this.activeModal = new Modal({ title: log ? 'Editar carga de combustible' : 'Registrar carga de combustible' });
   this.activeModal.open((bodyEl, modal) => {
     const form = new FuelForm(bodyEl, {
       log,
       vehicles: this.vehicles,
       defaultVehicleId: this.filters.vehicleId !== 'all' ? Number(this.filters.vehicleId) : actives[0]?.id,
       distanceUnit: getPreference('distanceUnit'),
       onCancel: () => modal.close(),
       onSubmit: async (payload) => {
         modal.setLocked(true);
         try {
           if (log) { await updateFuelLog(log.id, payload); notify('Carga actualizada.', 'success'); }
           else { await createFuelLog(payload); notify('Carga registrada.', 'success'); }
           modal.setLocked(false); modal.close();
           await this._loadData();
         } catch (err) { modal.setLocked(false); notify(err?.message || 'Error al guardar.', 'error'); throw err; }
       }
     });
     form.mount();
     return form;
   });
 }

 async _handleDelete(id) {
   const log = this.fuelLogs.find((l) => l.id === id);
   if (!log) return;
   this.activeConfirm?.destroy();
   this.activeConfirm = new ConfirmDialog({
     title: 'Eliminar carga de combustible',
     message: `¿Eliminar la carga del ${formatDate(log.date, { includeTime: true })} (${formatNumber(log.liters, 2)} L — ${formatCurrency(log.totalCost)})?`,
     impactItems: ['Se recalculará el odómetro del vehículo.', 'El rendimiento adyacente se actualizará automáticamente.'],
     confirmText: 'Eliminar carga',
     danger: true
   });
   const { confirmed } = await this.activeConfirm.open();
   if (!confirmed || this.destroyed) return;
   try {
     await deleteFuelLog(id);
     notify('Carga eliminada.', 'success');
     await this._loadData();
   } catch (err) { notify(err?.message || 'Error al eliminar.', 'error'); }
 }

 _handleClick(event) {
   const btn = event.target.closest('button[data-action]');
   if (!btn) return;
   const a = btn.dataset.action;
   if (a === 'new-fuel') this._openFormModal(null);
   if (a === 'edit-fuel') { const l = this.fuelLogs.find((x) => x.id === Number(btn.dataset.id)); if (l) this._openFormModal(l); }
   if (a === 'delete-fuel') this._handleDelete(Number(btn.dataset.id));
   if (a === 'load-more') { this.visibleCount += BATCH_SIZE; this._renderContent(); }
 }

 _clearState() {
   this.stateComponent?.destroy(); this.stateComponent = null;
   const root = this.container.querySelector('#fuel-content-root');
   if (root) root.innerHTML = '';
 }

 destroy() {
   this.destroyed = true;
   this.container.removeEventListener('click', this._onClick);
   this._clearState();
   this.filterBar?.destroy();
   this.activeModal?.destroy();
   this.activeConfirm?.destroy();
   this.container.innerHTML = '';
 }
}
