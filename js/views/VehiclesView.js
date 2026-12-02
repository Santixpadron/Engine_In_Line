import { VEHICLE_TYPES, FUEL_TYPES } from '../data/vehicleCatalog.js';
import {
  getAllVehicles,
  createVehicle,
  updateVehicle,
  toggleVehicleActive,
  getVehicleDeleteImpact,
  deleteVehicleCascade
} from '../repositories/vehicleRepository.js';
import { getPreference } from '../storage/preferences.js';
import { LoadingState } from '../components/common/LoadingState.js';
import { EmptyState } from '../components/common/EmptyState.js';
import { ErrorState } from '../components/common/ErrorState.js';
import { FilterBar } from '../components/common/FilterBar.js';
import { VehicleCard } from '../components/common/VehicleCard.js';
import { Pagination } from '../components/common/Pagination.js';
import { Modal } from '../components/common/Modal.js';
import { ConfirmDialog } from '../components/common/ConfirmDialog.js';
import { notify } from '../components/common/Toast.js';
import { VehicleForm } from '../components/vehicles/VehicleForm.js';

const PAGE_SIZE = 24;

export class VehiclesView {
  constructor(container, params, router) {
    this.container = container;
    this.router = router;
    this.vehicles = [];
    this.filters = { search: '', type: '', fuelType: '', status: 'all' };
    this.currentPage = 1;
    this.destroyed = false;

    this.filterBar = null;
    this.pagination = null;
    this.cards = [];
    this.stateComponent = null;
    this.activeModal = null;
    this.activeConfirm = null;

    this._onClick = this._handleClick.bind(this);
  }

  async mount() {
    this.container.addEventListener('click', this._onClick);
    this._renderShell();
    await this._loadData();
  }

  _renderShell() {
    this.container.innerHTML = `
      <div class="page-header">
        <div class="page-title-group">
          <h1>Vehículos</h1>
          <p class="page-subtitle">Administra tu flota, kilometraje actual y estado de actividad.</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn-primary" data-action="new-vehicle">
            + Agregar vehículo
          </button>
        </div>
      </div>

      <div id="vehicles-filter-root"></div>
      <div id="vehicles-content-root"></div>
      <div id="vehicles-pagination-root"></div>
    `;

    this.filterBar = new FilterBar(this.container.querySelector('#vehicles-filter-root'), {
      fields: [
        { name: 'search', label: 'Buscar', type: 'text', placeholder: 'Alias, marca, modelo o placa', defaultValue: '' },
        {
          name: 'type',
          label: 'Tipo',
          type: 'select',
          defaultValue: '',
          options: [{ value: '', label: 'Todos los tipos' }, ...VEHICLE_TYPES]
        },
        {
          name: 'fuelType',
          label: 'Combustible',
          type: 'select',
          defaultValue: '',
          options: [{ value: '', label: 'Todos' }, ...FUEL_TYPES]
        },
        {
          name: 'status',
          label: 'Estado',
          type: 'select',
          defaultValue: 'all',
          options: [
            { value: 'all', label: 'Todos' },
            { value: 'active', label: 'Activos' },
            { value: 'archived', label: 'Archivados' }
          ]
        }
      ],
      values: this.filters,
      onChange: (next) => {
        this.filters = next;
        this.currentPage = 1;
        this._renderList();
      }
    });
    this.filterBar.mount();

    this.pagination = new Pagination(this.container.querySelector('#vehicles-pagination-root'), {
      pageSize: PAGE_SIZE,
      onPageChange: (page) => {
        this.currentPage = page;
        this._renderList();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
    this.pagination.mount();
  }

  async _loadData() {
    const contentRoot = this.container.querySelector('#vehicles-content-root');
    this._clearListComponents();
    this.stateComponent = new LoadingState(contentRoot, { message: 'Cargando vehículos...' });
    this.stateComponent.mount();

    try {
      const list = await getAllVehicles();
      if (this.destroyed) return;
      this.vehicles = list;
      this._renderList();
    } catch (err) {
      if (this.destroyed) return;
      this._clearListComponents();
      this.stateComponent = new ErrorState(contentRoot, {
        title: 'No se pudieron cargar los vehículos',
        message: err?.message || 'Error al leer la base de datos local.',
        onRetry: () => this._loadData()
      });
      this.stateComponent.mount();
    }
  }

  _getFilteredVehicles() {
    const q = this.filters.search.trim().toLowerCase();
    return this.vehicles.filter((v) => {
      if (this.filters.type && v.type !== this.filters.type) return false;
      if (this.filters.fuelType && v.fuelType !== this.filters.fuelType) return false;
      if (this.filters.status === 'active' && !v.active) return false;
      if (this.filters.status === 'archived' && v.active) return false;
      if (q) {
        const haystack = `${v.alias} ${v.brand} ${v.model} ${v.plate || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }

  _renderList() {
    const contentRoot = this.container.querySelector('#vehicles-content-root');
    this._clearListComponents();

    if (this.vehicles.length === 0) {
      this.pagination?.update({ totalItems: 0, currentPage: 1 });
      this.stateComponent = new EmptyState(contentRoot, {
        icon: '🚗',
        title: 'Aún no tienes vehículos registrados',
        message: 'Agrega tu primer vehículo para comenzar a registrar servicios, repuestos y cargas de combustible.',
        actionLabel: 'Agregar vehículo',
        onAction: () => this._openFormModal(null)
      });
      this.stateComponent.mount();
      return;
    }

    const filtered = this._getFilteredVehicles();
    if (filtered.length === 0) {
      this.pagination?.update({ totalItems: 0, currentPage: 1 });
      this.stateComponent = new EmptyState(contentRoot, {
        icon: '🔍',
        title: 'Sin coincidencias',
        message: 'Ningún vehículo coincide con los filtros actuales.'
      });
      this.stateComponent.mount();
      return;
    }

    const start = (this.currentPage - 1) * PAGE_SIZE;
    const pageItems = filtered.slice(start, start + PAGE_SIZE);
    const distanceUnit = getPreference('distanceUnit');

    const grid = document.createElement('div');
    grid.className = 'grid-cards';
    contentRoot.appendChild(grid);

    for (const vehicle of pageItems) {
      const card = new VehicleCard(grid, {
        vehicle,
        distanceUnit,
        onEdit: (v) => this._openFormModal(v),
        onToggleArchive: (v) => this._handleToggleArchive(v),
        onDelete: (v) => this._handleDelete(v)
      });
      card.mount();
      this.cards.push(card);
    }

    this.pagination?.update({ totalItems: filtered.length, currentPage: this.currentPage });
  }

  _openFormModal(vehicle = null) {
    this.activeModal?.destroy();
    const distanceUnit = getPreference('distanceUnit');

    this.activeModal = new Modal({
      title: vehicle ? `Editar vehículo: ${vehicle.alias}` : 'Agregar vehículo'
    });

    this.activeModal.open((bodyEl, modal) => {
      const form = new VehicleForm(bodyEl, {
        vehicle,
        existingVehicles: this.vehicles,
        distanceUnit,
        onCancel: () => modal.close(),
        onSubmit: async (payload) => {
          modal.setLocked(true);
          try {
            if (vehicle) {
              await updateVehicle(vehicle.id, payload);
              notify('Vehículo actualizado correctamente.', 'success');
            } else {
              await createVehicle(payload);
              notify('Vehículo registrado correctamente.', 'success');
            }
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
      notify(
        updated.active
          ? `"${updated.alias}" fue reactivado.`
          : `"${updated.alias}" fue archivado y no aparecerá en nuevos registros.`,
        'info'
      );
      await this._loadData();
    } catch (err) {
      notify(err?.message || 'No se pudo cambiar el estado del vehículo.', 'error');
    }
  }

  async _handleDelete(vehicle) {
    try {
      const impact = await getVehicleDeleteImpact(vehicle.id);
      if (this.destroyed) return;

      this.activeConfirm?.destroy();
      this.activeConfirm = new ConfirmDialog({
        title: `Eliminar "${vehicle.alias}"`,
        message: 'Esta acción eliminará el vehículo y todo su historial asociado de forma permanente:',
        impactItems: [
          `${impact.servicesCount} servicio(s) (mantenimientos y reparaciones)`,
          `${impact.partsCount} repuesto(s) asignados al vehículo`,
          `${impact.fuelLogsCount} carga(s) de combustible`
        ],
        confirmText: 'Eliminar en cascada',
        danger: true
      });

      const { confirmed } = await this.activeConfirm.open();
      if (!confirmed || this.destroyed) return;

      await deleteVehicleCascade(vehicle.id);
      notify(`Vehículo "${vehicle.alias}" y su historial fueron eliminados.`, 'success');
      await this._loadData();
    } catch (err) {
      notify(err?.message || 'No se pudo eliminar el vehículo.', 'error');
    }
  }

  _handleClick(event) {
    if (event.target.closest('[data-action="new-vehicle"]')) {
      this._openFormModal(null);
    }
  }

  _clearListComponents() {
    for (const card of this.cards) card.destroy();
    this.cards = [];
    if (this.stateComponent) {
      this.stateComponent.destroy();
      this.stateComponent = null;
    }
    const contentRoot = this.container.querySelector('#vehicles-content-root');
    if (contentRoot) contentRoot.innerHTML = '';
  }

  destroy() {
    this.destroyed = true;
    this.container.removeEventListener('click', this._onClick);
    this._clearListComponents();
    this.filterBar?.destroy();
    this.pagination?.destroy();
    this.activeModal?.destroy();
    this.activeConfirm?.destroy();
    this.container.innerHTML = '';
  }
}