import { VEHICLE_TYPES, FUEL_TYPES } from '../data/vehicleCatalog.js';
import { getPreference } from '../data/storage.js';
import {
 getAllVehicles, createVehicle, updateVehicle,
 toggleVehicleActive, getVehicleDeleteImpact, deleteVehicleCascade
} from '../data/fleetRepository.js';
import { LoadingState } from '../components/LoadingState.js';
import { EmptyState } from '../components/EmptyState.js';
import { ErrorState } from '../components/ErrorState.js';
import { FilterBar } from '../components/FilterBar.js';
import { VehicleCard } from '../components/VehicleCard.js';
import { Modal } from '../components/Modal.js';
import { ConfirmDialog } from '../components/ConfirmDialog.js';
import { notify } from '../components/Toast.js';
import { VehicleForm } from '../components/VehicleForm.js';

const BATCH_SIZE = 24;

export class VehiclesView {
 constructor(container, params, router) {
   this.container = container;
   this.router = router;
   this.vehicles = [];
   this.filters = { search: '', type: '', fuelType: '', status: 'all' };
   this.visibleCount = BATCH_SIZE;
   this.destroyed = false;

   this.filterBar = null;
   this.cards = [];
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
         <h1>Vehículos</h1>
         <p class="page-subtitle">Administra tu flota, kilometraje actual y estado de actividad.</p>
       </div>
       <div class="page-actions">
         <button type="button" class="btn btn-primary" data-action="new-vehicle">+ Agregar vehículo</button>
       </div>
     </div>
     <div id="vehicles-filter-root"></div>
     <div id="vehicles-content-root"></div>
     <div id="vehicles-more-root"></div>
   `;

   this.filterBar = new FilterBar(this.container.querySelector('#vehicles-filter-root'), {
     fields: [
       { name: 'search', label: 'Buscar', type: 'text', placeholder: 'Alias, marca, modelo o placa', defaultValue: '' },
       { name: 'type', label: 'Tipo', type: 'select', defaultValue: '', options: [{ value: '', label: 'Todos los tipos' }, ...VEHICLE_TYPES] },
       { name: 'fuelType', label: 'Combustible', type: 'select', defaultValue: '', options: [{ value: '', label: 'Todos' }, ...FUEL_TYPES] },
       {
         name: 'status', label: 'Estado', type: 'select', defaultValue: 'all',
         options: [{ value: 'all', label: 'Todos' }, { value: 'active', label: 'Activos' }, { value: 'archived', label: 'Archivados' }]
       }
     ],
     values: this.filters,
     onChange: (next) => { this.filters = next; this.visibleCount = BATCH_SIZE; this._renderList(); }
   });
   this.filterBar.mount();
   await this._loadData();
 }

 async _loadData() {
   const contentRoot = this.container.querySelector('#vehicles-content-root');
   this._clearList();
   this.stateComponent = new LoadingState(contentRoot, { message: 'Cargando vehículos...' });
   this.stateComponent.mount();

   try {
     const list = await getAllVehicles();
     if (this.destroyed) return;
     this.vehicles = list;
     this._renderList();
   } catch (err) {
     if (this.destroyed) return;
     this._clearList();
     this.stateComponent = new ErrorState(contentRoot, {
       title: 'No se pudieron cargar los vehículos',
       message: err?.message || 'Error al leer IndexedDB.',
       onRetry: () => this._loadData()
     });
     this.stateComponent.mount();
   }
 }

 _getFiltered() {
   const q = this.filters.search.trim().toLowerCase();
   return this.vehicles.filter((v) => {
     if (this.filters.type && v.type !== this.filters.type) return false;
     if (this.filters.fuelType && v.fuelType !== this.filters.fuelType) return false;
     if (this.filters.status === 'active' && !v.active) return false;
     if (this.filters.status === 'archived' && v.active) return false;
     if (q && !`${v.alias} ${v.brand} ${v.model} ${v.plate || ''}`.toLowerCase().includes(q)) return false;
     return true;
   });
 }

 _renderList() {
   const contentRoot = this.container.querySelector('#vehicles-content-root');
   const moreRoot = this.container.querySelector('#vehicles-more-root');
   this._clearList();
   moreRoot.innerHTML = '';

   if (this.vehicles.length === 0) {
     this.stateComponent = new EmptyState(contentRoot, {
       icon: '🚗',
       title: 'Aún no tienes vehículos registrados',
       message: 'Agrega tu primer vehículo para comenzar a registrar servicios, repuestos y cargas.',
       actionLabel: 'Agregar vehículo',
       onAction: () => this._openFormModal(null)
     });
     this.stateComponent.mount();
     return;
   }

   const filtered = this._getFiltered();
   if (filtered.length === 0) {
     this.stateComponent = new EmptyState(contentRoot, {
       icon: '🔍',
       title: 'Sin coincidencias',
       message: 'Ningún vehículo coincide con los filtros actuales.'
     });
     this.stateComponent.mount();
     return;
   }

   const shown = filtered.slice(0, this.visibleCount);
   const unit = getPreference('distanceUnit');
   const grid = document.createElement('div');
   grid.className = 'grid-cards';
   contentRoot.appendChild(grid);

   for (const vehicle of shown) {
     const card = new VehicleCard(grid, {
       vehicle,
       distanceUnit: unit,
       onEdit: (v) => this._openFormModal(v),
       onToggleArchive: (v) => this._handleToggleArchive(v),
       onDelete: (v) => this._handleDelete(v)
     });
     card.mount();
     this.cards.push(card);
   }

   if (filtered.length > shown.length) {
     moreRoot.innerHTML = `
       <div class="load-more-bar">
         <span class="text-muted num">Mostrando ${shown.length} de ${filtered.length} vehículos</span>
         <button type="button" class="btn btn-secondary btn-sm" data-action="load-more">Cargar más</button>
       </div>
     `;
   }
 }

 _openFormModal(vehicle = null) {
   this.activeModal?.destroy();
   this.activeModal = new Modal({ title: vehicle ? `Editar vehículo: ${vehicle.alias}` : 'Agregar vehículo' });
   this.activeModal.open((bodyEl, modal) => {
     const form = new VehicleForm(bodyEl, {
       vehicle,
       existingVehicles: this.vehicles,
       distanceUnit: getPreference('distanceUnit'),
       onCancel: () => modal.close(),
       onSubmit: async (payload) => {
         modal.setLocked(true);
         try {
           if (vehicle) { await updateVehicle(vehicle.id, payload); notify('Vehículo actualizado.', 'success'); }
           else { await createVehicle(payload); notify('Vehículo registrado.', 'success'); }
           modal.setLocked(false);
           modal.close();
           await this._loadData();
         } catch (err) {
           modal.setLocked(false);
           notify(err?.message || 'No se pudo guardar el vehículo.', 'error');
           throw err;
         }
       }
     });
     form.mount();
     return form;
   });
 }

 async _handleToggleArchive(vehicle) {
   try {
     const updated = await toggleVehicleActive(vehicle.id);
     notify(updated.active ? `"${updated.alias}" reactivado.` : `"${updated.alias}" archivado.`, 'info');
     await this._loadData();
   } catch (err) {
     notify(err?.message || 'No se pudo cambiar el estado.', 'error');
   }
 }

 async _handleDelete(vehicle) {
   try {
     const impact = await getVehicleDeleteImpact(vehicle.id);
     if (this.destroyed) return;
     this.activeConfirm?.destroy();
     this.activeConfirm = new ConfirmDialog({
       title: `Eliminar "${vehicle.alias}"`,
       message: 'Esta acción eliminará el vehículo y todo su historial de forma permanente:',
       impactItems: [
         `${impact.servicesCount} servicio(s)`,
         `${impact.partsCount} repuesto(s)`,
         `${impact.fuelLogsCount} carga(s) de combustible`
       ],
       confirmText: 'Eliminar en cascada',
       danger: true
     });
     const { confirmed } = await this.activeConfirm.open();
     if (!confirmed || this.destroyed) return;
     await deleteVehicleCascade(vehicle.id);
     notify(`"${vehicle.alias}" y su historial fueron eliminados.`, 'success');
     await this._loadData();
   } catch (err) {
     notify(err?.message || 'No se pudo eliminar el vehículo.', 'error');
   }
 }

 _handleClick(event) {
   if (event.target.closest('[data-action="new-vehicle"]')) this._openFormModal(null);
   if (event.target.closest('[data-action="load-more"]')) {
     this.visibleCount += BATCH_SIZE;
     this._renderList();
   }
 }

 _clearList() {
   for (const c of this.cards) c.destroy();
   this.cards = [];
   this.stateComponent?.destroy();
   this.stateComponent = null;
   const root = this.container.querySelector('#vehicles-content-root');
   if (root) root.innerHTML = '';
 }

 destroy() {
   this.destroyed = true;
   this.container.removeEventListener('click', this._onClick);
   this._clearList();
   this.filterBar?.destroy();
   this.activeModal?.destroy();
   this.activeConfirm?.destroy();
   this.container.innerHTML = '';
 }
}
