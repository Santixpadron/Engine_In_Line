import { SERVICE_TYPES, SERVICE_CATEGORIES, SERVICE_STATUSES } from '../data/vehicleCatalog.js';
import { getPreference } from '../data/storage.js';
import { getAllVehicles } from '../data/fleetRepository.js';
import { getAllServices, getAllParts, toggleServiceStatus, deleteService } from '../data/maintenanceRepository.js';
import { buildPartsMap, calculateServiceCosts } from '../data/metrics.js';
import { escapeHtml, formatCurrency, formatDate, formatDistance } from '../data/utils.js';
import { LoadingState } from '../components/LoadingState.js';
import { EmptyState } from '../components/EmptyState.js';
import { ErrorState } from '../components/ErrorState.js';
import { FilterBar } from '../components/FilterBar.js';
import { ConfirmDialog } from '../components/ConfirmDialog.js';
import { notify } from '../components/Toast.js';

const BATCH_SIZE = 50;

export class ServicesView {
 constructor(container, params, router) {
   this.container = container;
   this.router = router;
   this.vehicles = [];
   this.services = [];
   this.parts = [];
   this.filters = { search: '', vehicleId: 'all', type: '', category: '', workshop: '', status: '', dateFrom: '', dateTo: '' };
   this.visibleCount = BATCH_SIZE;
   this.destroyed = false;

   this.filterBar = null;
   this.stateComponent = null;
   this.activeConfirm = null;
   this._onClick = this._handleClick.bind(this);
 }

 async mount() {
   this.container.addEventListener('click', this._onClick);
   this.container.innerHTML = `
     <div class="page-header">
       <div class="page-title-group">
         <h1>Servicios</h1>
         <p class="page-subtitle">Mantenimientos preventivos y reparaciones con sus tareas y repuestos.</p>
       </div>
       <div class="page-actions"><a href="#service/new" class="btn btn-primary">+ Registrar servicio</a></div>
     </div>
     <div id="services-filter-root"></div>
     <div id="services-content-root"></div>
     <div id="services-more-root"></div>
   `;

   this.filterBar = new FilterBar(this.container.querySelector('#services-filter-root'), {
     fields: this._buildFields(),
     values: this.filters,
     onChange: (next) => { this.filters = next; this.visibleCount = BATCH_SIZE; this._renderList(); }
   });
   this.filterBar.mount();
   await this._loadData();
 }

 _buildFields() {
   const workshops = [...new Set(this.services.map((s) => String(s.workshop || '').trim()).filter(Boolean))]
     .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
   return [
     { name: 'search', label: 'Buscar', type: 'text', placeholder: 'Descripción, taller o notas', defaultValue: '' },
     {
       name: 'vehicleId', label: 'Vehículo', type: 'select', defaultValue: 'all',
       options: [
         { value: 'all', label: 'Todos los vehículos' },
         ...this.vehicles.map((v) => ({ value: String(v.id), label: v.active ? v.alias : `${v.alias} (Archivado)` }))
       ]
     },
     { name: 'type', label: 'Tipo', type: 'select', defaultValue: '', options: [{ value: '', label: 'Todos' }, ...SERVICE_TYPES] },
     { name: 'category', label: 'Categoría', type: 'select', defaultValue: '', options: [{ value: '', label: 'Todas' }, ...SERVICE_CATEGORIES] },
     {
       name: 'workshop', label: 'Taller', type: 'select', defaultValue: '',
       options: [{ value: '', label: 'Todos' }, ...workshops.map((w) => ({ value: w, label: w }))]
     },
     { name: 'status', label: 'Estado', type: 'select', defaultValue: '', options: [{ value: '', label: 'Todos' }, ...SERVICE_STATUSES] },
     { name: 'dateFrom', label: 'Desde', type: 'date', defaultValue: '' },
     { name: 'dateTo', label: 'Hasta', type: 'date', defaultValue: '' }
   ];
 }

 async _loadData() {
   const contentRoot = this.container.querySelector('#services-content-root');
   this._clearState();
   this.stateComponent = new LoadingState(contentRoot, { message: 'Cargando servicios...' });
   this.stateComponent.mount();

   try {
     const [vehicles, services, parts] = await Promise.all([getAllVehicles(), getAllServices(), getAllParts()]);
     if (this.destroyed) return;
     this.vehicles = vehicles;
     this.services = services;
     this.parts = parts;
     this.filterBar.updateFields(this._buildFields(), this.filters);
     this._renderList();
   } catch (err) {
     if (this.destroyed) return;
     this._clearState();
     this.stateComponent = new ErrorState(contentRoot, {
       title: 'Error al cargar servicios',
       message: err?.message || 'No se pudieron leer los servicios.',
       onRetry: () => this._loadData()
     });
     this.stateComponent.mount();
   }
 }

 _getFiltered() {
   const q = this.filters.search.trim().toLowerCase();
   return this.services.filter((s) => {
     if (this.filters.vehicleId !== 'all' && s.vehicleId !== Number(this.filters.vehicleId)) return false;
     if (this.filters.type && s.type !== this.filters.type) return false;
     if (this.filters.category && s.category !== this.filters.category) return false;
     if (this.filters.workshop && String(s.workshop || '').trim() !== this.filters.workshop) return false;
     if (this.filters.status && s.status !== this.filters.status) return false;
     const ymd = String(s.date || '').slice(0, 10);
     if (this.filters.dateFrom && ymd < this.filters.dateFrom) return false;
     if (this.filters.dateTo && ymd > this.filters.dateTo) return false;
     if (q && !`${s.description || ''} ${s.workshop || ''} ${s.notes || ''}`.toLowerCase().includes(q)) return false;
     return true;
   });
 }

 _renderList() {
   const contentRoot = this.container.querySelector('#services-content-root');
   const moreRoot = this.container.querySelector('#services-more-root');
   this._clearState();
   moreRoot.innerHTML = '';

   if (this.vehicles.length === 0) {
     this.stateComponent = new EmptyState(contentRoot, {
       icon: '🔧', title: 'Primero registra un vehículo',
       message: 'Necesitas un vehículo activo para registrar servicios.',
       actionLabel: 'Ir a Vehículos', actionHref: '#vehicles'
     });
     this.stateComponent.mount();
     return;
   }

   const filtered = this._getFiltered();
   if (filtered.length === 0) {
     this.stateComponent = new EmptyState(contentRoot, {
       icon: '🔧',
       title: this.services.length === 0 ? 'Sin servicios registrados' : 'Sin coincidencias',
       message: this.services.length === 0 ? 'Registra tu primer mantenimiento o reparación.' : 'Ningún servicio coincide con los filtros.',
       actionLabel: this.services.length === 0 ? 'Registrar servicio' : '',
       actionHref: this.services.length === 0 ? '#service/new' : ''
     });
     this.stateComponent.mount();
     return;
   }

   const vMap = new Map(this.vehicles.map((v) => [v.id, v]));
   const pMap = buildPartsMap(this.parts);
   const unit = getPreference('distanceUnit');
   const shown = filtered.slice(0, this.visibleCount);

   contentRoot.innerHTML = `
     <div class="record-list">
       ${shown.map((srv) => {
         const v = vMap.get(srv.vehicleId);
         const costs = calculateServiceCosts(srv, pMap);
         const isPending = srv.status === 'pending';
         const title = srv.description || srv.tasks?.[0]?.name || (srv.type === 'repair' ? 'Reparación' : 'Mantenimiento');
         return `
           <article class="card record-card">
             <div class="record-card-main">
               <div class="record-badges">
                 <span class="badge ${srv.type === 'repair' ? 'badge-danger' : 'badge-primary'}">${srv.type === 'repair' ? 'Reparación' : 'Mantenimiento'}</span>
                 <span class="badge badge-neutral">${escapeHtml(srv.category)}</span>
                 <span class="badge ${isPending ? 'badge-warning' : 'badge-success'}">${isPending ? 'Pendiente' : 'Completado'}</span>
                 ${costs.associatedParts.length > 0 ? `<span class="badge badge-info">${costs.associatedParts.length} repuesto(s)</span>` : ''}
               </div>
               <h2 class="record-title"><a href="#service/${srv.id}">${escapeHtml(title)}</a></h2>
               <div class="record-meta">
                 <span>${v ? escapeHtml(v.alias) : 'Vehículo'}</span>
                 <span>${escapeHtml(formatDate(srv.date, { includeTime: true }))}</span>
                 <span class="num">${escapeHtml(formatDistance(srv.odometer, unit))}</span>
                 ${srv.workshop ? `<span>Taller: ${escapeHtml(srv.workshop)}</span>` : ''}
                 <span>${(srv.tasks || []).length} tarea(s)</span>
               </div>
             </div>
             <div class="record-card-side">
               <div class="record-amount num">${escapeHtml(formatCurrency(costs.totalCost))}</div>
               ${isPending ? '<span class="text-muted" style="font-size:0.78rem;">No suma al total</span>' : ''}
               <div class="page-actions">
                 <a href="#service/${srv.id}" class="btn btn-primary btn-sm">Detalle</a>
                 <button type="button" class="btn btn-secondary btn-sm" data-action="toggle-status" data-id="${srv.id}">${isPending ? 'Completar' : 'Marcar pendiente'}</button>
                 <button type="button" class="btn btn-ghost btn-sm text-danger" data-action="delete-service" data-id="${srv.id}">Eliminar</button>
               </div>
             </div>
           </article>
         `;
       }).join('')}
     </div>
   `;

   if (filtered.length > shown.length) {
     moreRoot.innerHTML = `
       <div class="load-more-bar">
         <span class="text-muted num">Mostrando ${shown.length} de ${filtered.length} servicios</span>
         <button type="button" class="btn btn-secondary btn-sm" data-action="load-more">Cargar más</button>
       </div>
     `;
   }
 }

 async _handleToggleStatus(id) {
   try {
     const u = await toggleServiceStatus(id);
     notify(u.status === 'completed' ? 'Servicio completado.' : 'Servicio marcado como pendiente.', 'info');
     await this._loadData();
   } catch (err) { notify(err?.message || 'Error al actualizar estado.', 'error'); }
 }

 async _handleDelete(id) {
   const srv = this.services.find((s) => s.id === id);
   if (!srv) return;
   const partsCount = (srv.partIds || []).length;
   this.activeConfirm?.destroy();
   this.activeConfirm = new ConfirmDialog({
     title: `Eliminar servicio #${srv.id}`,
     message: '¿Confirmas eliminar este servicio?',
     impactItems: [
       partsCount > 0 ? `${partsCount} repuesto(s) NO se eliminarán: volverán a estado pendiente.` : 'Sin repuestos asociados.',
       'El odómetro del vehículo se recalculará con las lecturas restantes.'
     ],
     confirmText: 'Eliminar servicio',
     danger: true
   });
   const { confirmed } = await this.activeConfirm.open();
   if (!confirmed || this.destroyed) return;
   try {
     await deleteService(id);
     notify('Servicio eliminado. Los repuestos quedaron pendientes.', 'success');
     await this._loadData();
   } catch (err) { notify(err?.message || 'Error al eliminar.', 'error'); }
 }

 _handleClick(event) {
   const btn = event.target.closest('button[data-action]');
   if (!btn) return;
   const a = btn.dataset.action;
   if (a === 'toggle-status') this._handleToggleStatus(Number(btn.dataset.id));
   if (a === 'delete-service') this._handleDelete(Number(btn.dataset.id));
   if (a === 'load-more') { this.visibleCount += BATCH_SIZE; this._renderList(); }
 }

 _clearState() {
   this.stateComponent?.destroy(); this.stateComponent = null;
   const root = this.container.querySelector('#services-content-root');
   if (root) root.innerHTML = '';
 }

 destroy() {
   this.destroyed = true;
   this.container.removeEventListener('click', this._onClick);
   this._clearState();
   this.filterBar?.destroy();
   this.activeConfirm?.destroy();
   this.container.innerHTML = '';
 }
}
