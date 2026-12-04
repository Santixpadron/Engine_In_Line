import { getPreference } from '../data/storage.js';
import { getAllVehicles, getAllFuelLogs } from '../data/fleetRepository.js';
import { getAllServices, getAllParts } from '../data/maintenanceRepository.js';
import { buildUnifiedHistory } from '../data/metrics.js';
import { escapeHtml, formatCurrency, formatDate, formatDistance, roundMoney } from '../data/utils.js';
import { LoadingState } from '../components/LoadingState.js';
import { EmptyState } from '../components/EmptyState.js';
import { ErrorState } from '../components/ErrorState.js';
import { FilterBar } from '../components/FilterBar.js';

const BATCH_SIZE = 50;

export class HistoryView {
 constructor(container, params, router) {
   this.container = container;
   this.router = router;
   this.vehicles = [];
   this.allItems = [];
   this.filters = { search: '', vehicleId: 'all', recordType: 'all', dateFrom: '', dateTo: '' };
   this.visibleCount = BATCH_SIZE;
   this.destroyed = false;

   this.filterBar = null;
   this.stateComponent = null;
   this._onClick = this._handleClick.bind(this);
 }

 async mount() {
   this.container.addEventListener('click', this._onClick);
   this.container.innerHTML = `
     <div class="page-header">
       <div class="page-title-group">
         <h1>Historial</h1>
         <p class="page-subtitle">Línea de tiempo unificada de servicios (con sus repuestos) y cargas de combustible.</p>
       </div>
     </div>
     <div id="history-filter-root"></div>
     <div id="history-totals-root"></div>
     <div id="history-content-root"></div>
     <div id="history-more-root"></div>
   `;

   this.filterBar = new FilterBar(this.container.querySelector('#history-filter-root'), {
     fields: this._buildFields(),
     values: this.filters,
     onChange: (next) => { this.filters = next; this.visibleCount = BATCH_SIZE; this._renderContent(); }
   });
   this.filterBar.mount();
   await this._loadData();
 }

 _buildFields() {
   return [
     { name: 'search', label: 'Buscar', type: 'text', placeholder: 'Descripción, taller, estación o notas', defaultValue: '' },
     {
       name: 'vehicleId', label: 'Vehículo', type: 'select', defaultValue: 'all',
       options: [
         { value: 'all', label: 'Todos los vehículos' },
         ...this.vehicles.map((v) => ({ value: String(v.id), label: v.active ? v.alias : `${v.alias} (Archivado)` }))
       ]
     },
     {
       name: 'recordType', label: 'Tipo de registro', type: 'select', defaultValue: 'all',
       options: [
         { value: 'all', label: 'Servicios y Combustible' },
         { value: 'service', label: 'Solo Servicios' },
         { value: 'fuel', label: 'Solo Combustible' }
       ]
     },
     { name: 'dateFrom', label: 'Desde', type: 'date', defaultValue: '' },
     { name: 'dateTo', label: 'Hasta', type: 'date', defaultValue: '' }
   ];
 }

 async _loadData() {
   const contentRoot = this.container.querySelector('#history-content-root');
   this._clearState();
   this.stateComponent = new LoadingState(contentRoot, { message: 'Construyendo historial...' });
   this.stateComponent.mount();

   try {
     const [vehicles, services, parts, fuelLogs] = await Promise.all([
       getAllVehicles(), getAllServices(), getAllParts(), getAllFuelLogs()
     ]);
     if (this.destroyed) return;
     this.vehicles = vehicles;
     this.allItems = buildUnifiedHistory({ vehicles, services, parts, fuelLogs });
     this.filterBar.updateFields(this._buildFields(), this.filters);
     this._renderContent();
   } catch (err) {
     if (this.destroyed) return;
     this._clearState();
     this.stateComponent = new ErrorState(contentRoot, {
       title: 'Error al cargar historial', message: err?.message || 'Error de lectura.', onRetry: () => this._loadData()
     });
     this.stateComponent.mount();
   }
 }

 _getFiltered() {
   const q = this.filters.search.trim().toLowerCase();
   return this.allItems.filter((item) => {
     if (this.filters.vehicleId !== 'all' && item.vehicleId !== Number(this.filters.vehicleId)) return false;
     if (this.filters.recordType !== 'all' && item.recordType !== this.filters.recordType) return false;
     const ymd = String(item.date || '').slice(0, 10);
     if (this.filters.dateFrom && ymd < this.filters.dateFrom) return false;
     if (this.filters.dateTo && ymd > this.filters.dateTo) return false;
     if (q && !`${item.title} ${item.place} ${item.notes} ${item.vehicleAlias}`.toLowerCase().includes(q)) return false;
     return true;
   });
 }

 _renderContent() {
   const totalsRoot = this.container.querySelector('#history-totals-root');
   const contentRoot = this.container.querySelector('#history-content-root');
   const moreRoot = this.container.querySelector('#history-more-root');
   this._clearState();
   moreRoot.innerHTML = '';

   const filtered = this._getFiltered();
   let srvRaw = 0, fuelRaw = 0;
   for (const item of filtered) {
     if (item.recordType === 'service') srvRaw += item.effectiveCost;
     else fuelRaw += item.effectiveCost;
   }

   totalsRoot.innerHTML = `
     <section class="kpi-grid" aria-label="Totales del historial">
       <div class="card kpi-card is-highlight"><span class="kpi-label">Total general</span><span class="kpi-value num">${escapeHtml(formatCurrency(roundMoney(srvRaw + fuelRaw)))}</span><span class="kpi-sub">${filtered.length} registro(s)</span></div>
       <div class="card kpi-card"><span class="kpi-label">Servicios completados</span><span class="kpi-value num">${escapeHtml(formatCurrency(roundMoney(srvRaw)))}</span><span class="kpi-sub">Pendientes aportan 0</span></div>
       <div class="card kpi-card"><span class="kpi-label">Combustible</span><span class="kpi-value num">${escapeHtml(formatCurrency(roundMoney(fuelRaw)))}</span><span class="kpi-sub">Cargas filtradas</span></div>
     </section>
   `;

   if (filtered.length === 0) {
     this.stateComponent = new EmptyState(contentRoot, {
       icon: '🕒', title: 'Sin registros para mostrar', message: 'No hay servicios ni cargas que coincidan con los filtros.'
     });
     this.stateComponent.mount();
     return;
   }

   const unit = getPreference('distanceUnit');
   const shown = filtered.slice(0, this.visibleCount);

   contentRoot.innerHTML = `
     <div class="timeline-list">
       ${shown.map((item) => {
         const isSrv = item.recordType === 'service';
         const isPending = isSrv && item.status === 'pending';
         const marker = isPending ? 'is-pending' : (isSrv ? 'is-service' : 'is-fuel');
         return `
           <article class="card timeline-item">
             <div class="timeline-marker ${marker}" aria-hidden="true"></div>
             <div class="timeline-content">
               <div class="record-badges">
                 <span class="badge ${isSrv ? 'badge-primary' : 'badge-info'}">${isSrv ? 'Servicio' : 'Combustible'}</span>
                 ${isSrv ? `<span class="badge badge-neutral">${item.serviceType === 'repair' ? 'Reparación' : 'Mantenimiento'}</span>` : ''}
                 ${isPending ? '<span class="badge badge-warning">Pendiente</span>' : ''}
                 ${!isSrv ? `<span class="badge badge-neutral">${item.status === 'full' ? 'Tanque lleno' : 'Parcial'}</span>` : ''}
                 ${item.partsCount > 0 ? `<span class="badge badge-info">${item.partsCount} repuesto(s)</span>` : ''}
               </div>
               <h2 class="record-title"><a href="${isSrv ? `#service/${item.id}` : '#fuel'}">${escapeHtml(item.title)}</a></h2>
               <div class="record-meta">
                 <span><a href="#vehicle/${item.vehicleId}">${escapeHtml(item.vehicleAlias)}</a></span>
                 <span>${escapeHtml(formatDate(item.date, { includeTime: true }))}</span>
                 <span class="num">${escapeHtml(formatDistance(item.odometer, unit))}</span>
                 ${item.place ? `<span>${escapeHtml(item.place)}</span>` : ''}
               </div>
               ${item.notes ? `<div class="text-muted" style="font-size:0.84rem;">${escapeHtml(item.notes)}</div>` : ''}
             </div>
             <div class="timeline-side">
               <span class="record-amount num">${escapeHtml(formatCurrency(item.displayCost))}</span>
               ${isPending ? '<span class="text-muted" style="font-size:0.78rem;">Aporta $0 (pendiente)</span>' : ''}
             </div>
           </article>
         `;
       }).join('')}
     </div>
   `;

   if (filtered.length > shown.length) {
     moreRoot.innerHTML = `
       <div class="load-more-bar">
         <span class="text-muted num">Mostrando ${shown.length} de ${filtered.length} registros</span>
         <button type="button" class="btn btn-secondary btn-sm" data-action="load-more">Cargar más</button>
       </div>
     `;
   }
 }

 _handleClick(event) {
   if (event.target.closest('[data-action="load-more"]')) {
     this.visibleCount += BATCH_SIZE;
     this._renderContent();
   }
 }

 _clearState() {
   this.stateComponent?.destroy(); this.stateComponent = null;
   const root = this.container.querySelector('#history-content-root');
   if (root) root.innerHTML = '';
 }

 destroy() {
   this.destroyed = true;
   this.container.removeEventListener('click', this._onClick);
   this._clearState();
   this.filterBar?.destroy();
   this.container.innerHTML = '';
 }
}
