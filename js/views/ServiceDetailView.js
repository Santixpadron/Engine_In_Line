import { getPreference } from '../data/storage.js';
import { getAllVehicles } from '../data/fleetRepository.js';
import {
 getAllServices, getServiceById, getAllParts, toggleServiceStatus,
 deleteService, attachPartToService, detachPartFromService, createAndAttachPartToService
} from '../data/maintenanceRepository.js';
import { buildPartsMap, buildPartToServiceMap, calculateServiceCosts } from '../data/metrics.js';
import { escapeHtml, formatCurrency, formatDate, formatDistance } from '../data/utils.js';
import { LoadingState } from '../components/LoadingState.js';
import { EmptyState } from '../components/EmptyState.js';
import { ErrorState } from '../components/ErrorState.js';
import { Modal } from '../components/Modal.js';
import { ConfirmDialog } from '../components/ConfirmDialog.js';
import { notify } from '../components/Toast.js';
import { PartForm } from '../components/PartForm.js';

export class ServiceDetailView {
 constructor(container, params, router) {
   this.container = container;
   this.serviceId = Number(params.id);
   this.router = router;
   this.service = null;
   this.vehicle = null;
   this.vehicles = [];
   this.allServices = [];
   this.allParts = [];
   this.destroyed = false;

   this.stateComponent = null;
   this.emptyPartsState = null;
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
   this.stateComponent = new LoadingState(this.container, { message: 'Cargando detalle del servicio...' });
   this.stateComponent.mount();

   if (!Number.isInteger(this.serviceId) || this.serviceId <= 0) { this._renderNotFound(); return; }

   try {
     const [service, vehicles, allServices, allParts] = await Promise.all([
       getServiceById(this.serviceId), getAllVehicles(), getAllServices(), getAllParts()
     ]);
     if (this.destroyed) return;
     if (!service) { this._renderNotFound(); return; }

     this.service = service;
     this.vehicles = vehicles;
     this.vehicle = vehicles.find((v) => v.id === service.vehicleId) || null;
     this.allServices = allServices;
     this.allParts = allParts;
     this._render();
   } catch (err) {
     if (this.destroyed) return;
     this._clearStates();
     this.stateComponent = new ErrorState(this.container, {
       title: 'Error al cargar servicio', message: err?.message || 'Error de lectura.', onRetry: () => this._loadData()
     });
     this.stateComponent.mount();
   }
 }

 _renderNotFound() {
   this._clearStates();
   this.stateComponent = new ErrorState(this.container, {
     title: 'Servicio no encontrado', message: 'El servicio solicitado no existe o fue eliminado.', showHomeLink: true
   });
   this.stateComponent.mount();
 }

 _render() {
   this._clearStates();
   const s = this.service;
   const unit = getPreference('distanceUnit');
   const costs = calculateServiceCosts(s, buildPartsMap(this.allParts));
   const partOwners = buildPartToServiceMap(this.allServices);
   const isPending = s.status === 'pending';

   const currentSet = new Set(s.partIds || []);
   const candidates = this.allParts.filter(
     (p) => !currentSet.has(p.id) && (p.vehicleId == null || p.vehicleId === s.vehicleId)
   );

   this.container.innerHTML = `
     <button type="button" class="btn btn-ghost btn-sm back-btn" data-action="back">← Volver</button>

     <div class="page-header">
       <div class="page-title-group">
         <h1>${s.type === 'repair' ? 'Reparación' : 'Mantenimiento'} #${s.id}</h1>
         <p class="page-subtitle">
           ${this.vehicle ? `<a href="#vehicle/${this.vehicle.id}">${escapeHtml(this.vehicle.alias)}</a>` : 'Vehículo'}
           · ${escapeHtml(s.category)} · ${escapeHtml(formatDate(s.date, { includeTime: true }))}
         </p>
       </div>
       <div class="page-actions">
         <button type="button" class="btn btn-secondary btn-sm" data-action="toggle-status">${isPending ? 'Completar' : 'Marcar pendiente'}</button>
         <a href="#service/${s.id}/edit" class="btn btn-secondary btn-sm">Editar</a>
         <button type="button" class="btn btn-danger btn-sm" data-action="delete-service">Eliminar</button>
       </div>
     </div>

     ${isPending ? '<div class="alert alert-warning" style="margin-bottom:1rem;">Servicio <strong>Pendiente</strong>: ni el servicio ni sus repuestos suman a los totales del Resumen.</div>' : ''}

     <div class="grid-2" style="margin-bottom:1.25rem;">
       <section class="card">
         <div class="card-header">
           <h2>Información general</h2>
           <span class="badge ${isPending ? 'badge-warning' : 'badge-success'}">${isPending ? 'Pendiente' : 'Completado'}</span>
         </div>
         <div class="card-body stack">
           <div class="detail-meta-grid" style="margin-top:0;">
             <div class="detail-meta-item"><span class="detail-meta-label">Odómetro</span><span class="detail-meta-value num">${escapeHtml(formatDistance(s.odometer, unit))}</span></div>
             <div class="detail-meta-item"><span class="detail-meta-label">Taller</span><span class="detail-meta-value">${s.workshop ? escapeHtml(s.workshop) : 'Por cuenta propia'}</span></div>
             <div class="detail-meta-item"><span class="detail-meta-label">Finalizado el</span><span class="detail-meta-value">${s.completedAt ? escapeHtml(formatDate(s.completedAt, { includeTime: true })) : '—'}</span></div>
           </div>
           ${s.description ? `<div><strong>Descripción:</strong><p style="margin:0.25rem 0 0;">${escapeHtml(s.description)}</p></div>` : ''}
           ${s.notes ? `<div><strong>Notas:</strong><p class="text-muted" style="margin:0.25rem 0 0;">${escapeHtml(s.notes)}</p></div>` : ''}
         </div>
       </section>

       <section class="card">
         <div class="card-header"><h2>Desglose de costos</h2></div>
         <div class="card-body cost-breakdown">
           <div class="cost-row"><span>Tareas realizadas (${(s.tasks || []).length})</span><strong class="num">${escapeHtml(formatCurrency(costs.tasksTotal))}</strong></div>
           <div class="cost-row"><span>Repuestos asociados (${costs.associatedParts.length})</span><strong class="num">${escapeHtml(formatCurrency(costs.partsTotal))}</strong></div>
           <div class="cost-row"><span>Mano de obra adicional</span><strong class="num">${escapeHtml(formatCurrency(costs.laborCost))}</strong></div>
           <div class="cost-total-row"><span>Costo total</span><span class="num">${escapeHtml(formatCurrency(costs.totalCost))}</span></div>
           <span class="form-hint">Cada repuesto cuenta una sola vez por su costo total.</span>
         </div>
       </section>
     </div>

     <section class="card" style="margin-bottom:1.25rem;">
       <div class="card-header"><h2>Tareas realizadas</h2></div>
       <div class="card-body">
         ${(s.tasks || []).length === 0
           ? '<p class="text-muted" style="margin:0;">Sin tareas individuales detalladas.</p>'
           : `<div class="associated-parts-grid">${s.tasks.map((t) => `
               <div class="associated-part-item">
                 <div><strong>${escapeHtml(t.name)}</strong>${t.notes ? `<div class="text-muted" style="font-size:0.84rem;">${escapeHtml(t.notes)}</div>` : ''}</div>
                 <strong class="num">${escapeHtml(formatCurrency(t.cost))}</strong>
               </div>`).join('')}</div>`}
       </div>
     </section>

     <section class="card">
       <div class="card-header">
         <h2>Repuestos utilizados</h2>
         <button type="button" class="btn btn-primary btn-sm" data-action="register-part">+ Registrar repuesto</button>
       </div>
       <div class="card-body stack">
         ${candidates.length > 0 ? `
           <div style="display:flex; flex-wrap:wrap; gap:0.6rem; align-items:flex-end;">
             <div class="form-group" style="flex:1; min-width:220px;">
               <label class="form-label" for="attach-part-select">Asociar repuesto existente</label>
               <select id="attach-part-select" class="form-control">
                 <option value="">Selecciona un repuesto...</option>
                 ${candidates.map((p) => {
                   const owner = partOwners.get(p.id);
                   return `<option value="${p.id}">${escapeHtml(p.name)} — ${escapeHtml(formatCurrency(p.totalCost))}${owner ? ` [En Servicio #${owner.id}]` : ' [Pendiente]'}</option>`;
                 }).join('')}
               </select>
             </div>
             <button type="button" class="btn btn-secondary" data-action="attach-part">Asociar</button>
           </div>
         ` : ''}
         <div id="service-parts-root"></div>
       </div>
     </section>
   `;

   const partsRoot = this.container.querySelector('#service-parts-root');
   if (costs.associatedParts.length === 0) {
     this.emptyPartsState = new EmptyState(partsRoot, {
       icon: '🔩',
       title: 'Este servicio no tiene repuestos asociados',
       message: 'Registra un repuesto nuevo en modal o asocia uno existente.',
       actionLabel: 'Registrar repuesto',
       onAction: () => this._openRegisterPartModal()
     });
     this.emptyPartsState.mount();
     return;
   }

   partsRoot.innerHTML = `
     <div class="associated-parts-grid">
       ${costs.associatedParts.map((p) => `
         <div class="associated-part-item">
           <div>
             <strong><a href="#part/${p.id}">${escapeHtml(p.name)}</a></strong>
             <div class="text-muted" style="font-size:0.84rem;">${escapeHtml(p.category)} · Cant: ${p.quantity}${p.brand ? ` · ${escapeHtml(p.brand)}` : ''}</div>
           </div>
           <div class="page-actions">
             <strong class="num">${escapeHtml(formatCurrency(p.totalCost))}</strong>
             <button type="button" class="btn btn-ghost btn-sm text-danger" data-action="detach-part" data-part-id="${p.id}">Desasociar</button>
           </div>
         </div>
       `).join('')}
     </div>
   `;
 }

 _openRegisterPartModal() {
   this.activeModal?.destroy();
   this.activeModal = new Modal({ title: `Registrar repuesto — Servicio #${this.service.id}` });
   this.activeModal.open((bodyEl, modal) => {
     const form = new PartForm(bodyEl, {
       mode: 'modal',
       vehicles: this.vehicles,
       lockedVehicleId: this.service.vehicleId,
       onCancel: () => modal.close(),
       onSubmit: async (payload) => {
         modal.setLocked(true);
         try {
           await createAndAttachPartToService(this.service.id, payload);
           notify('Repuesto registrado y asociado.', 'success');
           modal.setLocked(false); modal.close();
           await this._loadData();
         } catch (err) { modal.setLocked(false); notify(err?.message || 'Error al registrar repuesto.', 'error'); throw err; }
       }
     });
     form.mount();
     return form;
   });
 }

 async _handleAttachSelectedPart() {
   const partId = Number(this.container.querySelector('#attach-part-select')?.value);
   if (!partId) { notify('Selecciona un repuesto.', 'warning'); return; }

   const currentOwner = buildPartToServiceMap(this.allServices).get(partId);
   if (currentOwner && currentOwner.id !== this.service.id) {
     this.activeConfirm?.destroy();
     this.activeConfirm = new ConfirmDialog({
       title: 'Repuesto asociado a otro servicio',
       message: `Pertenece actualmente al Servicio #${currentOwner.id}. Para moverlo debe desasociarse primero.`,
       impactItems: [`Se desasociará del Servicio #${currentOwner.id}.`, `Se asociará al Servicio #${this.service.id}.`],
       confirmText: 'Desasociar y mover',
       danger: true
     });
     const { confirmed } = await this.activeConfirm.open();
     if (!confirmed || this.destroyed) return;
     try {
       await detachPartFromService(currentOwner.id, partId);
       await attachPartToService(this.service.id, partId);
       notify('Repuesto movido a este servicio.', 'success');
       await this._loadData();
     } catch (err) { notify(err?.message || 'No se pudo mover.', 'error'); }
     return;
   }

   try {
     await attachPartToService(this.service.id, partId);
     notify('Repuesto asociado.', 'success');
     await this._loadData();
   } catch (err) { notify(err?.message || 'No se pudo asociar.', 'error'); }
 }

 async _handleDetachPart(partId) {
   const part = this.allParts.find((p) => p.id === partId);
   this.activeConfirm?.destroy();
   this.activeConfirm = new ConfirmDialog({
     title: 'Desasociar repuesto',
     message: `¿Desasociar "${part?.name || `Repuesto #${partId}`}" de este servicio?`,
     impactItems: ['El repuesto volverá a estado pendiente.', 'Su costo se descontará de este servicio.'],
     confirmText: 'Desasociar',
     danger: true
   });
   const { confirmed } = await this.activeConfirm.open();
   if (!confirmed || this.destroyed) return;
   try { await detachPartFromService(this.service.id, partId); notify('Repuesto desasociado.', 'info'); await this._loadData(); }
   catch (err) { notify(err?.message || 'Error al desasociar.', 'error'); }
 }

 async _handleToggleStatus() {
   try {
     const u = await toggleServiceStatus(this.service.id);
     notify(u.status === 'completed' ? 'Servicio completado.' : 'Servicio marcado como pendiente.', 'info');
     await this._loadData();
   } catch (err) { notify(err?.message || 'Error al cambiar estado.', 'error'); }
 }

 async _handleDeleteService() {
   const count = (this.service.partIds || []).length;
   this.activeConfirm?.destroy();
   this.activeConfirm = new ConfirmDialog({
     title: `Eliminar servicio #${this.service.id}`,
     message: '¿Confirmas eliminar este servicio?',
     impactItems: [count > 0 ? `${count} repuesto(s) quedarán en estado pendiente.` : 'Sin repuestos asociados.', 'El odómetro del vehículo se recalculará.'],
     confirmText: 'Eliminar servicio',
     danger: true
   });
   const { confirmed } = await this.activeConfirm.open();
   if (!confirmed || this.destroyed) return;
   try { await deleteService(this.service.id); notify('Servicio eliminado.', 'success'); this.router.navigate('#services'); }
   catch (err) { notify(err?.message || 'Error al eliminar.', 'error'); }
 }

 _handleClick(event) {
   const btn = event.target.closest('button[data-action]');
   if (!btn) return;
   const a = btn.dataset.action;
   if (a === 'back') this.router.back('#services');
   if (a === 'register-part') this._openRegisterPartModal();
   if (a === 'attach-part') this._handleAttachSelectedPart();
   if (a === 'detach-part') this._handleDetachPart(Number(btn.dataset.partId));
   if (a === 'toggle-status') this._handleToggleStatus();
   if (a === 'delete-service') this._handleDeleteService();
 }

 _clearStates() {
   this.stateComponent?.destroy(); this.stateComponent = null;
   this.emptyPartsState?.destroy(); this.emptyPartsState = null;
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
