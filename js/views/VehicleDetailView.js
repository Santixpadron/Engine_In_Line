import { getVehicleAsset } from '../data/vehicleCatalog.js';
import { getPreference } from '../data/storage.js';
import {
 getAllVehicles, getVehicleById, updateVehicle, toggleVehicleActive,
 getVehicleDeleteImpact, deleteVehicleCascade, getFuelLogsByVehicle, createFuelLog
} from '../data/fleetRepository.js';
import { getServicesByVehicle, getPartsByVehicle } from '../data/maintenanceRepository.js';
import {
 calculateFuelPeriodSummary, buildPartsMap, calculateServiceCosts,
 getPendingPartsSummary, buildUnifiedHistory
} from '../data/metrics.js';
import { escapeHtml, formatCurrency, formatDate, formatDistance, formatEfficiency, roundMoney } from '../data/utils.js';
import { LoadingState } from '../components/LoadingState.js';
import { ErrorState } from '../components/ErrorState.js';
import { EmptyState } from '../components/EmptyState.js';
import { Modal } from '../components/Modal.js';
import { ConfirmDialog } from '../components/ConfirmDialog.js';
import { notify } from '../components/Toast.js';
import { VehicleForm } from '../components/VehicleForm.js';
import { FuelForm } from '../components/FuelForm.js';

export class VehicleDetailView {
 constructor(container, params, router) {
   this.container = container;
   this.vehicleId = Number(params.id);
   this.router = router;
   this.vehicle = null;
   this.allVehicles = [];
   this.services = [];
   this.parts = [];
   this.fuelLogs = [];
   this.destroyed = false;

   this.stateComponent = null;
   this.emptyHistoryState = null;
   this.activeModal = null;
   this.activeConfirm = null;
   this._onClick = this._handleClick.bind(this);
 }

 async mount() {
   this.container.addEventListener('click', this._onClick);
   await this._loadData();
 }

 async _loadData() {
   this._clearStates();
   this.stateComponent = new LoadingState(this.container, { message: 'Cargando ficha del vehículo...' });
   this.stateComponent.mount();

   if (!Number.isInteger(this.vehicleId) || this.vehicleId <= 0) { this._renderNotFound(); return; }

   try {
     const [vehicle, allVehicles, services, parts, fuelLogs] = await Promise.all([
       getVehicleById(this.vehicleId),
       getAllVehicles(),
       getServicesByVehicle(this.vehicleId),
       getPartsByVehicle(this.vehicleId),
       getFuelLogsByVehicle(this.vehicleId)
     ]);
     if (this.destroyed) return;
     if (!vehicle) { this._renderNotFound(); return; }

     this.vehicle = vehicle;
     this.allVehicles = allVehicles;
     this.services = services;
     this.parts = parts;
     this.fuelLogs = fuelLogs;
     this._render();
   } catch (err) {
     if (this.destroyed) return;
     this._clearStates();
     this.stateComponent = new ErrorState(this.container, {
       title: 'Error al cargar el vehículo',
       message: err?.message || 'No se pudo consultar la ficha.',
       onRetry: () => this._loadData()
     });
     this.stateComponent.mount();
   }
 }

 _renderNotFound() {
   this._clearStates();
   this.stateComponent = new ErrorState(this.container, {
     title: 'Vehículo no encontrado',
     message: 'El vehículo solicitado no existe o fue eliminado.',
     showHomeLink: true
   });
   this.stateComponent.mount();
 }

 _render() {
   this._clearStates();
   const v = this.vehicle;
   const unit = getPreference('distanceUnit');
   const partsMap = buildPartsMap(this.parts);

   let srvSpend = 0, completedCount = 0, pendingCount = 0;
   for (const s of this.services) {
     if (s.status === 'completed') { completedCount += 1; srvSpend += calculateServiceCosts(s, partsMap).totalCost; }
     else pendingCount += 1;
   }

   const fuelSummary = calculateFuelPeriodSummary(this.fuelLogs, this.fuelLogs);
   const pendingParts = getPendingPartsSummary(this.parts, this.services, v.id);
   const totalSpent = roundMoney(srvSpend + fuelSummary.totalCost);
   const timeline = buildUnifiedHistory({ vehicles: [v], services: this.services, parts: this.parts, fuelLogs: this.fuelLogs }).slice(0, 10);

   this.container.innerHTML = `
     <button type="button" class="btn btn-ghost btn-sm back-btn" data-action="back">← Volver</button>

     <div class="page-header">
       <div class="page-title-group">
         <h1>${escapeHtml(v.alias)}</h1>
         <p class="page-subtitle">${escapeHtml(v.brand)} ${escapeHtml(v.model)} · ${escapeHtml(v.year)}</p>
       </div>
       <div class="page-actions">
         ${v.active ? `
           <a href="#service/new" class="btn btn-secondary btn-sm">+ Servicio</a>
           <button type="button" class="btn btn-primary btn-sm" data-action="new-fuel">+ Registrar carga</button>
         ` : ''}
         <button type="button" class="btn btn-secondary btn-sm" data-action="edit">Editar</button>
         <button type="button" class="btn btn-secondary btn-sm" data-action="archive">${v.active ? 'Archivar' : 'Reactivar'}</button>
         <button type="button" class="btn btn-danger btn-sm" data-action="delete">Eliminar</button>
       </div>
     </div>

     <section class="card" style="margin-bottom: 1.25rem;">
       <div class="card-body">
         <div class="vehicle-detail-hero">
           <div class="vehicle-detail-thumb">
             <img src="${escapeHtml(v.image || getVehicleAsset(v.type))}" alt="Ilustración de ${escapeHtml(v.type)} para ${escapeHtml(v.alias)}" />
           </div>
           <div>
             <div class="record-badges" style="margin-bottom: 0.6rem;">
               <span class="badge ${v.active ? 'badge-success' : 'badge-neutral'}">${v.active ? 'Activo' : 'Archivado'}</span>
               <span class="badge badge-neutral">${escapeHtml(v.type)}</span>
               <span class="badge badge-info">${escapeHtml(v.fuelType)}</span>
             </div>
             <div class="detail-meta-grid">
               <div class="detail-meta-item"><span class="detail-meta-label">Odómetro actual</span><span class="detail-meta-value num">${escapeHtml(formatDistance(v.odometer, unit))}</span></div>
               <div class="detail-meta-item"><span class="detail-meta-label">Placa</span><span class="detail-meta-value">${v.plate ? escapeHtml(v.plate) : 'Sin placa'}</span></div>
               <div class="detail-meta-item"><span class="detail-meta-label">Registrado el</span><span class="detail-meta-value">${escapeHtml(formatDate(v.createdAt))}</span></div>
               <div class="detail-meta-item"><span class="detail-meta-label">Rendimiento promedio</span><span class="detail-meta-value num">${escapeHtml(formatEfficiency(fuelSummary.averageEfficiency, unit))}</span></div>
             </div>
             ${v.notes ? `<p class="text-muted" style="margin: 0.85rem 0 0;"><strong>Notas:</strong> ${escapeHtml(v.notes)}</p>` : ''}
           </div>
         </div>
       </div>
     </section>

     <section class="kpi-grid" aria-label="Totales del vehículo">
       <div class="card kpi-card is-highlight"><span class="kpi-label">Gasto total acumulado</span><span class="kpi-value num">${escapeHtml(formatCurrency(totalSpent))}</span><span class="kpi-sub">Servicios completados + combustible</span></div>
       <div class="card kpi-card"><span class="kpi-label">Servicios completados</span><span class="kpi-value num">${escapeHtml(formatCurrency(srvSpend))}</span><span class="kpi-sub">${completedCount} completado(s) · ${pendingCount} pendiente(s)</span></div>
       <div class="card kpi-card"><span class="kpi-label">Combustible</span><span class="kpi-value num">${escapeHtml(formatCurrency(fuelSummary.totalCost))}</span><span class="kpi-sub">${fuelSummary.count} carga(s)</span></div>
       <div class="card kpi-card is-info"><span class="kpi-label">Repuestos pendientes</span><span class="kpi-value num">${escapeHtml(formatCurrency(pendingParts.totalCost))}</span><span class="kpi-sub">${pendingParts.count} sin asociar (informativo)</span></div>
     </section>

     <section class="card">
       <div class="card-header">
         <h2>Historial reciente del vehículo</h2>
         <a href="#history" class="btn btn-ghost btn-sm">Ver historial completo</a>
       </div>
       <div class="card-body" id="vehicle-history-root"></div>
     </section>
   `;

   const historyRoot = this.container.querySelector('#vehicle-history-root');
   if (timeline.length === 0) {
     this.emptyHistoryState = new EmptyState(historyRoot, {
       icon: '🗂️', title: 'Sin historial registrado', message: 'Aún no hay servicios ni cargas para este vehículo.'
     });
     this.emptyHistoryState.mount();
     return;
   }

   historyRoot.innerHTML = `
     <div class="timeline-list">
       ${timeline.map((item) => {
         const isSrv = item.recordType === 'service';
         const isPending = isSrv && item.status === 'pending';
         const marker = isPending ? 'is-pending' : (isSrv ? 'is-service' : 'is-fuel');
         return `
           <article class="card timeline-item">
             <div class="timeline-marker ${marker}" aria-hidden="true"></div>
             <div class="timeline-content">
               <div class="record-badges">
                 <span class="badge ${isSrv ? 'badge-primary' : 'badge-info'}">${isSrv ? (item.serviceType === 'repair' ? 'Reparación' : 'Mantenimiento') : 'Combustible'}</span>
                 ${isPending ? '<span class="badge badge-warning">Pendiente</span>' : ''}
                 ${!isSrv ? `<span class="badge badge-neutral">${item.status === 'full' ? 'Tanque lleno' : 'Parcial'}</span>` : ''}
               </div>
               <h2 class="record-title"><a href="${isSrv ? `#service/${item.id}` : '#fuel'}">${escapeHtml(item.title)}</a></h2>
               <div class="record-meta">
                 <span>${escapeHtml(formatDate(item.date, { includeTime: true }))}</span>
                 <span class="num">${escapeHtml(formatDistance(item.odometer, unit))}</span>
                 ${item.place ? `<span>${escapeHtml(item.place)}</span>` : ''}
               </div>
             </div>
             <div class="timeline-side">
               <span class="record-amount num">${escapeHtml(formatCurrency(item.displayCost))}</span>
               ${isPending ? '<span class="text-muted" style="font-size:0.78rem;">No suma al total</span>' : ''}
             </div>
           </article>
         `;
       }).join('')}
     </div>
   `;
 }

 _openEditModal() {
   this.activeModal?.destroy();
   this.activeModal = new Modal({ title: `Editar vehículo: ${this.vehicle.alias}` });
   this.activeModal.open((bodyEl, modal) => {
     const form = new VehicleForm(bodyEl, {
       vehicle: this.vehicle, existingVehicles: this.allVehicles, distanceUnit: getPreference('distanceUnit'),
       onCancel: () => modal.close(),
       onSubmit: async (payload) => {
         modal.setLocked(true);
         try {
           await updateVehicle(this.vehicle.id, payload);
           notify('Vehículo actualizado.', 'success');
           modal.setLocked(false); modal.close();
           await this._loadData();
         } catch (err) { modal.setLocked(false); notify(err?.message || 'Error al actualizar.', 'error'); throw err; }
       }
     });
     form.mount();
     return form;
   });
 }

 _openFuelModal() {
   this.activeModal?.destroy();
   this.activeModal = new Modal({ title: `Registrar carga — ${this.vehicle.alias}` });
   this.activeModal.open((bodyEl, modal) => {
     const form = new FuelForm(bodyEl, {
       vehicles: this.allVehicles, defaultVehicleId: this.vehicle.id, distanceUnit: getPreference('distanceUnit'),
       onCancel: () => modal.close(),
       onSubmit: async (payload) => {
         modal.setLocked(true);
         try {
           await createFuelLog(payload);
           notify('Carga registrada.', 'success');
           modal.setLocked(false); modal.close();
           await this._loadData();
         } catch (err) { modal.setLocked(false); notify(err?.message || 'Error al registrar carga.', 'error'); throw err; }
       }
     });
     form.mount();
     return form;
   });
 }

 async _handleArchive() {
   try {
     const u = await toggleVehicleActive(this.vehicle.id);
     notify(u.active ? 'Vehículo reactivado.' : 'Vehículo archivado.', 'info');
     await this._loadData();
   } catch (err) { notify(err?.message || 'No se pudo cambiar el estado.', 'error'); }
 }

 async _handleDelete() {
   try {
     const impact = await getVehicleDeleteImpact(this.vehicle.id);
     if (this.destroyed) return;
     this.activeConfirm?.destroy();
     this.activeConfirm = new ConfirmDialog({
       title: `Eliminar "${this.vehicle.alias}"`,
       message: 'Se eliminarán permanentemente el vehículo y todos sus registros asociados:',
       impactItems: [`${impact.servicesCount} servicio(s)`, `${impact.partsCount} repuesto(s)`, `${impact.fuelLogsCount} carga(s)`],
       confirmText: 'Eliminar en cascada',
       danger: true
     });
     const { confirmed } = await this.activeConfirm.open();
     if (!confirmed || this.destroyed) return;
     await deleteVehicleCascade(this.vehicle.id);
     notify('Vehículo eliminado en cascada.', 'success');
     this.router.navigate('#vehicles');
   } catch (err) { notify(err?.message || 'No se pudo eliminar.', 'error'); }
 }

 _handleClick(event) {
   const btn = event.target.closest('button[data-action]');
   if (!btn) return;
   const a = btn.dataset.action;
   if (a === 'back') this.router.back('#vehicles');
   if (a === 'edit') this._openEditModal();
   if (a === 'new-fuel') this._openFuelModal();
   if (a === 'archive') this._handleArchive();
   if (a === 'delete') this._handleDelete();
 }

 _clearStates() {
   this.stateComponent?.destroy(); this.stateComponent = null;
   this.emptyHistoryState?.destroy(); this.emptyHistoryState = null;
 }

 destroy() {
   this.destroyed = true;
   this.container.removeEventListener('click', this._onClick);
   this._clearStates();
   this.activeModal?.destroy();
   this.activeConfirm?.destroy();
   this.container.innerHTML = '';
 }
}
