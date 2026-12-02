import { SERVICE_TYPES, SERVICE_CATEGORIES, SERVICE_STATUSES } from '../data/vehicleCatalog.js';
import { getAllVehicles } from '../repositories/vehicleRepository.js';
import { getAllServices, toggleServiceStatus, deleteService } from '../repositories/serviceRepository.js';
import { getAllParts } from '../repositories/partRepository.js';
import { buildPartsMap, calculateServiceCosts } from '../domain/serviceMetrics.js';
import { getPreference } from '../storage/preferences.js';
import { escapeHtml, formatCurrency, formatDate, formatDistance } from '../utils/format.js';
import { LoadingState } from '../components/common/LoadingState.js';
import { EmptyState } from '../components/common/EmptyState.js';
import { ErrorState } from '../components/common/ErrorState.js';
import { FilterBar } from '../components/common/FilterBar.js';
import { Pagination } from '../components/common/Pagination.js';
import { ConfirmDialog } from '../components/common/ConfirmDialog.js';
import { notify } from '../components/common/Toast.js';

const PAGE_SIZE = 50;

export class ServicesView {
  constructor(container, params, router) {
    this.container = container;
    this.router = router;
    this.vehicles = [];
    this.services = [];
    this.parts = [];
    this.filters = {
      search: '',
      vehicleId: 'all',
      type: '',
      category: '',
      status: '',
      dateFrom: '',
      dateTo: ''
    };
    this.currentPage = 1;
    this.destroyed = false;

    this.filterBar = null;
    this.pagination = null;
    this.stateComponent = null;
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
          <h1>Servicios</h1>
          <p class="page-subtitle">Mantenimientos preventivos y reparaciones con sus tareas y repuestos.</p>
        </div>
        <div class="page-actions">
          <a href="#service/new" class="btn btn-primary">+ Registrar servicio</a>
        </div>
      </div>

      <div id="services-filter-root"></div>
      <div id="services-content-root"></div>
      <div id="services-pagination-root"></div>
    `;

    this.filterBar = new FilterBar(this.container.querySelector('#services-filter-root'), {
      fields: this._buildFilterFields(),
      values: this.filters,
      onChange: (next) => {
        this.filters = next;
        this.currentPage = 1;
        this._renderList();
      }
    });
    this.filterBar.mount();

    this.pagination = new Pagination(this.container.querySelector('#services-pagination-root'), {
      pageSize: PAGE_SIZE,
      onPageChange: (page) => {
        this.currentPage = page;
        this._renderList();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
    this.pagination.mount();
  }

  _buildFilterFields() {
    return [
      { name: 'search', label: 'Buscar', type: 'text', placeholder: 'Descripción, taller o notas', defaultValue: '' },
      {
        name: 'vehicleId',
        label: 'Vehículo',
        type: 'select',
        defaultValue: 'all',
        options: [
          { value: 'all', label: 'Todos los vehículos' },
          ...this.vehicles.map((v) => ({ value: String(v.id), label: v.active ? v.alias : `${v.alias} (Archivado)` }))
        ]
      },
      { name: 'type', label: 'Tipo', type: 'select', defaultValue: '', options: [{ value: '', label: 'Todos' }, ...SERVICE_TYPES] },
      { name: 'category', label: 'Categoría', type: 'select', defaultValue: '', options: [{ value: '', label: 'Todas' }, ...SERVICE_CATEGORIES] },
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
      const [vehicles, services, parts] = await Promise.all([
        getAllVehicles(),
        getAllServices(),
        getAllParts()
      ]);
      if (this.destroyed) return;
      this.vehicles = vehicles;
      this.services = services;
      this.parts = parts;
      this.filterBar.updateFields(this._buildFilterFields(), this.filters);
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
      if (this.filters.status && s.status !== this.filters.status) return false;
      const ymd = String(s.date || '').slice(0, 10);
      if (this.filters.dateFrom && ymd < this.filters.dateFrom) return false;
      if (this.filters.dateTo && ymd > this.filters.dateTo) return false;
      if (q) {
        const hay = `${s.description || ''} ${s.workshop || ''} ${s.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  _renderList() {
    const contentRoot = this.container.querySelector('#services-content-root');
    this._clearState();

    if (this.vehicles.length === 0) {
      this.pagination.update({ totalItems: 0, currentPage: 1 });
      this.stateComponent = new EmptyState(contentRoot, {
        icon: '🔧',
        title: 'Primero registra un vehículo',
        message: 'Necesitas al menos un vehículo activo para registrar mantenimientos o reparaciones.',
        actionLabel: 'Ir a Vehículos',
        actionHref: '#vehicles'
      });
      this.stateComponent.mount();
      return;
    }

    const filtered = this._getFiltered();
    if (filtered.length === 0) {
      this.pagination.update({ totalItems: 0, currentPage: 1 });
      this.stateComponent = new EmptyState(contentRoot, {
        icon: '🔧',
        title: this.services.length === 0 ? 'Sin servicios registrados' : 'Sin coincidencias',
        message: this.services.length === 0
          ? 'Registra tu primer mantenimiento o reparación para llevar control de costos.'
          : 'Ningún servicio coincide con los filtros seleccionados.',
        actionLabel: this.services.length === 0 ? 'Registrar servicio' : '',
        actionHref: this.services.length === 0 ? '#service/new' : ''
      });
      this.stateComponent.mount();
      return;
    }

    const vehicleMap = new Map(this.vehicles.map((v) => [v.id, v]));
    const partsMap = buildPartsMap(this.parts);
    const unit = getPreference('distanceUnit');
    const start = (this.currentPage - 1) * PAGE_SIZE;
    const pageItems = filtered.slice(start, start + PAGE_SIZE);

    contentRoot.innerHTML = `
      <div class="record-list">
        ${pageItems.map((srv) => {
          const vehicle = vehicleMap.get(srv.vehicleId);
          const costs = calculateServiceCosts(srv, partsMap);
          const isPending = srv.status === 'pending';
          const title = srv.description || srv.tasks?.[0]?.name || (srv.type === 'repair' ? 'Reparación' : 'Mantenimiento');
          return `
            <article class="card record-card">
              <div class="record-card-main">
                <div class="record-badges">
                  <span class="badge ${srv.type === 'repair' ? 'badge-danger' : 'badge-primary'}">
                    ${srv.type === 'repair' ? 'Reparación' : 'Mantenimiento'}
                  </span>
                  <span class="badge badge-neutral">${escapeHtml(srv.category)}</span>
                  <span class="badge ${isPending ? 'badge-warning' : 'badge-success'}">
                    ${isPending ? 'Pendiente' : 'Completado'}
                  </span>
                  ${costs.associatedParts.length > 0 ? `<span class="badge badge-info">${costs.associatedParts.length} repuesto(s)</span>` : ''}
                </div>
                <h3 class="record-title">
                  <a href="#service/${srv.id}">${escapeHtml(title)}</a>
                </h3>
                <div class="record-meta">
                  <span>${vehicle ? escapeHtml(vehicle.alias) : 'Vehículo'}</span>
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
                  <button type="button" class="btn btn-secondary btn-sm" data-action="toggle-status" data-id="${srv.id}">
                    ${isPending ? 'Completar' : 'Marcar pendiente'}
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm text-danger" data-action="delete-service" data-id="${srv.id}">
                    Eliminar
                  </button>
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;

    this.pagination.update({ totalItems: filtered.length, currentPage: this.currentPage });
  }

  async _handleToggleStatus(id) {
    try {
      const updated = await toggleServiceStatus(id);
      notify(
        updated.status === 'completed'
          ? 'Servicio marcado como completado. Ahora suma a los totales.'
          : 'Servicio marcado como pendiente. Ya no suma a los totales.',
        'info'
      );
      await this._loadData();
    } catch (err) {
      notify(err?.message || 'No se pudo actualizar el estado.', 'error');
    }
  }

  async _handleDelete(id) {
    const srv = this.services.find((s) => s.id === id);
    if (!srv) return;

    const partsCount = (srv.partIds || []).length;
    this.activeConfirm?.destroy();
    this.activeConfirm = new ConfirmDialog({
      title: `Eliminar servicio #${srv.id}`,
      message: '¿Estás seguro de eliminar este servicio?',
      impactItems: [
        partsCount > 0
          ? `${partsCount} repuesto(s) asociado(s) NO se eliminarán: volverán a estado pendiente.`
          : 'No tiene repuestos asociados.',
        'El odómetro del vehículo se recalculará con las lecturas restantes.'
      ],
      confirmText: 'Eliminar servicio',
      danger: true
    });

    const { confirmed } = await this.activeConfirm.open();
    if (!confirmed || this.destroyed) return;

    try {
      await deleteService(id);
      notify('Servicio eliminado. Los repuestos asociados quedaron pendientes.', 'success');
      await this._loadData();
    } catch (err) {
      notify(err?.message || 'No se pudo eliminar el servicio.', 'error');
    }
  }

  _handleClick(event) {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    if (btn.dataset.action === 'toggle-status') this._handleToggleStatus(id);
    if (btn.dataset.action === 'delete-service') this._handleDelete(id);
  }

  _clearState() {
    this.stateComponent?.destroy();
    this.stateComponent = null;
    const root = this.container.querySelector('#services-content-root');
    if (root) root.innerHTML = '';
  }

  destroy() {
    this.destroyed = true;
    this.container.removeEventListener('click', this._onClick);
    this._clearState();
    this.filterBar?.destroy();
    this.pagination?.destroy();
    this.activeConfirm?.destroy();
    this.container.innerHTML = '';
  }
}
