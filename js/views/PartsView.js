import { PART_CATEGORIES } from '../data/vehicleCatalog.js';
import { getAllVehicles } from '../data/fleetRepository.js';
import { getAllServices, getAllParts, deletePart } from '../data/maintenanceRepository.js';
import { buildPartToServiceMap, getPendingPartsSummary } from '../data/metrics.js';
import { escapeHtml, formatCurrency, formatDate } from '../data/utils.js';
import { LoadingState } from '../components/LoadingState.js';
import { EmptyState } from '../components/EmptyState.js';
import { ErrorState } from '../components/ErrorState.js';
import { FilterBar } from '../components/FilterBar.js';
import { ConfirmDialog } from '../components/ConfirmDialog.js';
import { notify } from '../components/Toast.js';

const BATCH_SIZE = 50;

export class PartsView {
 constructor(container, params, router) {
   this.container = container;
   this.router = router;
   this.vehicles = [];
   this.services = [];
   this.parts = [];
   this.filters = { search: '', vehicleId: 'all', category: '', supplier: '', status: '', dateFrom: '', dateTo: '' };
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
         <h1>Repuestos</h1>
         <p class="page-subtitle">Piezas, consumibles y accesorios comprados para tus vehículos.</p>
       </div>
       <div class="page-actions"><a href="#part/new" class="btn btn-primary">+ Registrar repuesto</a></div>
     </div>
     <div id="parts-pending-root"></div>
     <div id="parts-filter-root"></div>
     <div id="parts-content-root"></div>
     <div id="parts-more-root"></div>
   `;

   this.filterBar = new FilterBar(this.container.querySelector('#parts-filter-root'), {
     fields: this._buildFields(),
     values: this.filters,
     onChange: (next) => { this.filters = next; this.visibleCount = BATCH_SIZE; this._renderList(); }
   });
   this.filterBar.mount();
   await this._loadData();
 }

 _buildFields() {
   const suppliers = [...new Set(this.parts.map((p) => String(p.supplier || '').trim()).filter(Boolean))]
     .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
   return [
     { name: 'search', label: 'Buscar', type: 'text', placeholder: 'Nombre, marca, N° parte o proveedor', defaultValue: '' },
     {
       name: 'vehicleId', label: 'Vehículo', type: 'select', defaultValue: 'all',
       options: [
         { value: 'all', label: 'Todos' },
         { value: 'none', label: 'Sin vehículo asignado' },
         ...this.vehicles.map((v) => ({ value: String(v.id), label: v.active ? v.alias : `${v.alias} (Archivado)` }))
       ]
     },
     { name: 'category', label: 'Categoría', type: 'select', defaultValue: '', options: [{ value: '', label: 'Todas' }, ...PART_CATEGORIES] },
     {
       name: 'supplier', label: 'Proveedor', type: 'select', defaultValue: '',
       options: [{ value: '', label: 'Todos' }, ...suppliers.map((sp) => ({ value: sp, label: sp }))]
     },
     {
       name: 'status', label: 'Estado', type: 'select', defaultValue: '',
       options: [{ value: '', label: 'Todos' }, { value: 'attached', label: 'Asociado' }, { value: 'pending', label: 'Pendiente' }]
     },
     { name: 'dateFrom', label: 'Desde', type: 'date', defaultValue: '' },
     { name: 'dateTo', label: 'Hasta', type: 'date', defaultValue: '' }
   ];
 }

 async _loadData() {
   const contentRoot = this.container.querySelector('#parts-content-root');
   this._clearState();
   this.stateComponent = new LoadingState(contentRoot, { message: 'Cargando repuestos...' });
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
       title: 'Error al cargar repuestos', message: err?.message || 'Error de lectura.', onRetry: () => this._loadData()
     });
     this.stateComponent.mount();
   }
 }

 _getFiltered(ownerMap) {
   const q = this.filters.search.trim().toLowerCase();
   return this.parts.filter((p) => {
     if (this.filters.vehicleId === 'none' && p.vehicleId != null) return false;
     if (this.filters.vehicleId !== 'all' && this.filters.vehicleId !== 'none' && p.vehicleId !== Number(this.filters.vehicleId)) return false;
     if (this.filters.category && p.category !== this.filters.category) return false;
     if (this.filters.supplier && String(p.supplier || '').trim() !== this.filters.supplier) return false;
     const attached = ownerMap.has(p.id);
     if (this.filters.status === 'attached' && !attached) return false;
     if (this.filters.status === 'pending' && attached) return false;
     const ymd = String(p.date || '').slice(0, 10);
     if (this.filters.dateFrom && ymd < this.filters.dateFrom) return false;
     if (this.filters.dateTo && ymd > this.filters.dateTo) return false;
     if (q && !`${p.name} ${p.brand || ''} ${p.partNumber || ''} ${p.supplier || ''}`.toLowerCase().includes(q)) return false;
     return true;
   });
 }

 _renderList() {
   const pendingRoot = this.container.querySelector('#parts-pending-root');
   const contentRoot = this.container.querySelector('#parts-content-root');
   const moreRoot = this.container.querySelector('#parts-more-root');
   this._clearState();
   moreRoot.innerHTML = '';

   const ownerMap = buildPartToServiceMap(this.services);
   const vFilter = this.filters.vehicleId !== 'all' && this.filters.vehicleId !== 'none' ? this.filters.vehicleId : 'all';
   const pending = getPendingPartsSummary(this.parts, this.services, vFilter);

   pendingRoot.innerHTML = pending.count > 0
     ? `
       <div class="pending-summary-banner" role="region" aria-label="Repuestos pendientes">
         <div>
           <strong>Repuestos pendientes (sin servicio): ${pending.count}</strong>
           <div style="font-size:0.86rem;">Monto informativo; no se suma al Resumen hasta asociarse a un servicio completado.</div>
         </div>
         <strong class="num" style="font-size:1.15rem;">${escapeHtml(formatCurrency(pending.totalCost))}</strong>
       </div>
     `
     : '';

   const filtered = this._getFiltered(ownerMap);
   if (filtered.length === 0) {
     this.stateComponent = new EmptyState(contentRoot, {
       icon: '🔩',
       title: this.parts.length === 0 ? 'Sin repuestos registrados' : 'Sin coincidencias',
       message: this.parts.length === 0 ? 'Registra repuestos o consumibles y asócialos después a tus servicios.' : 'Ningún repuesto coincide con los filtros.',
       actionLabel: this.parts.length === 0 ? 'Registrar repuesto' : '',
       actionHref: this.parts.length === 0 ? '#part/new' : ''
     });
     this.stateComponent.mount();
     return;
   }

   const vMap = new Map(this.vehicles.map((v) => [v.id, v]));
   const shown = filtered.slice(0, this.visibleCount);

   contentRoot.innerHTML = `
     <div class="record-list">
       ${shown.map((p) => {
         const v = p.vehicleId ? vMap.get(p.vehicleId) : null;
         const owner = ownerMap.get(p.id);
         return `
           <article class="card record-card">
             <div class="record-card-main">
               <div class="record-badges">
                 <span class="badge badge-neutral">${escapeHtml(p.category)}</span>
                 ${owner ? `<a href="#service/${owner.id}" class="badge badge-success">Asociado · Servicio #${owner.id}</a>` : '<span class="badge badge-warning">Pendiente</span>'}
                 ${v ? `<span class="badge badge-info">${escapeHtml(v.alias)}</span>` : '<span class="badge badge-neutral">Sin vehículo</span>'}
               </div>
               <h2 class="record-title"><a href="#part/${p.id}">${escapeHtml(p.name)}</a></h2>
               <div class="record-meta">
                 <span>${escapeHtml(formatDate(p.date))}</span>
                 <span>Cant: ${p.quantity}</span>
                 ${p.brand ? `<span>Marca: ${escapeHtml(p.brand)}</span>` : ''}
                 ${p.partNumber ? `<span>Ref: ${escapeHtml(p.partNumber)}</span>` : ''}
                 ${p.supplier ? `<span>Proveedor: ${escapeHtml(p.supplier)}</span>` : ''}
               </div>
             </div>
             <div class="record-card-side">
               <div class="record-amount num">${escapeHtml(formatCurrency(p.totalCost))}</div>
               <div class="page-actions">
                 <a href="#part/${p.id}" class="btn btn-primary btn-sm">Detalle</a>
                 <a href="#part/${p.id}/edit" class="btn btn-secondary btn-sm">Editar</a>
                 <button type="button" class="btn btn-ghost btn-sm text-danger" data-action="delete-part" data-id="${p.id}">Eliminar</button>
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
         <span class="text-muted num">Mostrando ${shown.length} de ${filtered.length} repuestos</span>
         <button type="button" class="btn btn-secondary btn-sm" data-action="load-more">Cargar más</button>
       </div>
     `;
   }
 }

 async _handleDelete(id) {
   const part = this.parts.find((p) => p.id === id);
   if (!part) return;
   const owner = buildPartToServiceMap(this.services).get(id);
   this.activeConfirm?.destroy();
   this.activeConfirm = new ConfirmDialog({
     title: `Eliminar "${part.name}"`,
     message: '¿Confirmas la eliminación permanente de este repuesto?',
     impactItems: owner ? [`Se quitará automáticamente del Servicio #${owner.id}.`] : ['Está pendiente y no pertenece a ningún servicio.'],
     confirmText: 'Eliminar repuesto',
     danger: true
   });
   const { confirmed } = await this.activeConfirm.open();
   if (!confirmed || this.destroyed) return;
   try { await deletePart(id); notify('Repuesto eliminado.', 'success'); await this._loadData(); }
   catch (err) { notify(err?.message || 'Error al eliminar.', 'error'); }
 }

 _handleClick(event) {
   const btn = event.target.closest('button[data-action]');
   if (!btn) return;
   if (btn.dataset.action === 'delete-part') this._handleDelete(Number(btn.dataset.id));
   if (btn.dataset.action === 'load-more') { this.visibleCount += BATCH_SIZE; this._renderList(); }
 }

 _clearState() {
   this.stateComponent?.destroy(); this.stateComponent = null;
   const root = this.container.querySelector('#parts-content-root');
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
