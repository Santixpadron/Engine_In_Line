import { PART_CATEGORIES } from '../data/vehicleCatalog.js';
import { getAllVehicles } from '../repositories/vehicleRepository.js';
import { getAllServices } from '../repositories/serviceRepository.js';
import { getAllParts, deletePart } from '../repositories/partRepository.js';
import { buildPartToServiceMap, getPendingPartsSummary } from '../domain/serviceMetrics.js';
import { escapeHtml, formatCurrency, formatDate } from '../utils/format.js';
import { LoadingState } from '../components/common/LoadingState.js';
import { EmptyState } from '../components/common/EmptyState.js';
import { ErrorState } from '../components/common/ErrorState.js';
import { FilterBar } from '../components/common/FilterBar.js';
import { Pagination } from '../components/common/Pagination.js';
import { ConfirmDialog } from '../components/common/ConfirmDialog.js';
import { notify } from '../components/common/Toast.js';

const PAGE_SIZE = 50;

export class PartsView {
  constructor(container, params, router) {
    this.container = container;
    this.router = router;
    this.vehicles = [];
    this.services = [];
    this.parts = [];
    this.filters = {
      search: '',
      vehicleId: 'all',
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
          <h1>Repuestos</h1>
          <p class="page-subtitle">Piezas, consumibles y accesorios comprados para tus vehículos.</p>
        </div>
        <div class="page-actions">
          <a href="#part/new" class="btn btn-primary">+ Registrar repuesto</a>
        </div>
      </div>

      <div id="parts-pending-root"></div>
      <div id="parts-filter-root"></div>
      <div id="parts-content-root"></div>
      <div id="parts-pagination-root"></div>
    `;

    this.filterBar = new FilterBar(this.container.querySelector('#parts-filter-root'), {
      fields: this._buildFilterFields(),
      values: this.filters,
      onChange: (next) => {
        this.filters = next;
        this.currentPage = 1;
        this._renderList();
      }
    });
    this.filterBar.mount();

    this.pagination = new Pagination(this.container.querySelector('#parts-pagination-root'), {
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
      { name: 'search', label: 'Buscar', type: 'text', placeholder: 'Nombre, marca, N° parte o proveedor', defaultValue: '' },
      {
        name: 'vehicleId',
        label: 'Vehículo',
        type: 'select',
        defaultValue: 'all',
        options: [
          { value: 'all', label: 'Todos' },
          { value: 'none', label: 'Sin vehículo asignado' },
          ...this.vehicles.map((v) => ({ value: String(v.id), label: v.active ? v.alias : `${v.alias} (Archivado)` }))
        ]
      },
      { name: 'category', label: 'Categoría', type: 'select', defaultValue: '', options: [{ value: '', label: 'Todas' }, ...PART_CATEGORIES] },
      {
        name: 'status',
        label: 'Estado',
        type: 'select',
        defaultValue: '',
        options: [
          { value: '', label: 'Todos' },
          { value: 'attached', label: 'Asociado a servicio' },
          { value: 'pending', label: 'Pendiente (sin servicio)' }
        ]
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
        title: 'Error al cargar repuestos',
        message: err?.message || 'No se pudieron leer los repuestos.',
        onRetry: () => this._loadData()
      });
      this.stateComponent.mount();
    }
  }

  _getFiltered(ownerMap) {
    const q = this.filters.search.trim().toLowerCase();
    return this.parts.filter((p) => {
      if (this.filters.vehicleId === 'none' && p.vehicleId !== null && p.vehicleId !== undefined) return false;
      if (this.filters.vehicleId !== 'all' && this.filters.vehicleId !== 'none' && p.vehicleId !== Number(this.filters.vehicleId)) {
        return false;
      }
      if (this.filters.category && p.category !== this.filters.category) return false;
      const isAttached = ownerMap.has(p.id);
      if (this.filters.status === 'attached' && !isAttached) return false;
      if (this.filters.status === 'pending' && isAttached) return false;
      const ymd = String(p.date || '').slice(0, 10);
      if (this.filters.dateFrom && ymd < this.filters.dateFrom) return false;
      if (this.filters.dateTo && ymd > this.filters.dateTo) return false;
      if (q) {
        const hay = `${p.name} ${p.brand || ''} ${p.partNumber || ''} ${p.supplier || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  _renderList() {
    const pendingRoot = this.container.querySelector('#parts-pending-root');
    const contentRoot = this.container.querySelector('#parts-content-root');
    this._clearState();

    const ownerMap = buildPartToServiceMap(this.services);
    const vehicleFilter =
      this.filters.vehicleId !== 'all' && this.filters.vehicleId !== 'none'
        ? this.filters.vehicleId
        : 'all';
    const pendingSummary = getPendingPartsSummary(this.parts, this.services, vehicleFilter);

    pendingRoot.innerHTML = pendingSummary.count > 0
      ? `
        <div class="pending-summary-banner" role="region" aria-label="Resumen de repuestos pendientes">
          <div>
            <strong>Repuestos pendientes (sin asociar a servicio): ${pendingSummary.count}</strong>
            <div style="font-size:0.86rem;">Este monto es informativo y no se suma al Resumen hasta asociarse a un servicio completado.</div>
          </div>
          <strong class="num" style="font-size:1.15rem;">${escapeHtml(formatCurrency(pendingSummary.totalCost))}</strong>
        </div>
      `
      : '';

    const filtered = this._getFiltered(ownerMap);
    if (filtered.length === 0) {
      this.pagination.update({ totalItems: 0, currentPage: 1 });
      this.stateComponent = new EmptyState(contentRoot, {
        icon: '🔩',
        title: this.parts.length === 0 ? 'Sin repuestos registrados' : 'Sin coincidencias',
        message: this.parts.length === 0
          ? 'Registra compras de repuestos, accesorios o consumibles. Puedes asociarlos después a un servicio.'
          : 'Ningún repuesto coincide con los filtros actuales.',
        actionLabel: this.parts.length === 0 ? 'Registrar repuesto' : '',
        actionHref: this.parts.length === 0 ? '#part/new' : ''
      });
      this.stateComponent.mount();
      return;
    }

    const vehicleMap = new Map(this.vehicles.map((v) => [v.id, v]));
    const start = (this.currentPage - 1) * PAGE_SIZE;
    const pageItems = filtered.slice(start, start + PAGE_SIZE);

    contentRoot.innerHTML = `
      <div class="record-list">
        ${pageItems.map((p) => {
          const v = p.vehicleId ? vehicleMap.get(p.vehicleId) : null;
          const owner = ownerMap.get(p.id);
          return `
            <article class="card record-card">
              <div class="record-card-main">
                <div class="record-badges">
                  <span class="badge badge-neutral">${escapeHtml(p.category)}</span>
                  ${owner
                    ? `<a href="#service/${owner.id}" class="badge badge-success">Asociado · Servicio #${owner.id}</a>`
                    : '<span class="badge badge-warning">Pendiente</span>'}
                  ${v ? `<span class="badge badge-info">${escapeHtml(v.alias)}</span>` : '<span class="badge badge-neutral">Sin vehículo</span>'}
                </div>
                <h3 class="record-title">
                  <a href="#part/${p.id}">${escapeHtml(p.name)}</a>
                </h3>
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
                  <button type="button" class="btn btn-ghost btn-sm text-danger" data-action="delete-part" data-id="${p.id}">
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

  async _handleDelete(id) {
    const part = this.parts.find((p) => p.id === id);
    if (!part) return;
    const owner = buildPartToServiceMap(this.services).get(id);

    this.activeConfirm?.destroy();
    this.activeConfirm = new ConfirmDialog({
      title: `Eliminar "${part.name}"`,
      message: '¿Confirmas la eliminación permanente de este repuesto?',
      impactItems: owner
        ? [`Se quitará automáticamente del Servicio #${owner.id} y se descontará de su total.`]
        : ['El repuesto está pendiente y no pertenece a ningún servicio.'],
      confirmText: 'Eliminar repuesto',
      danger: true
    });

    const { confirmed } = await this.activeConfirm.open();
    if (!confirmed || this.destroyed) return;

    try {
      await deletePart(id);
      notify('Repuesto eliminado.', 'success');
      await this._loadData();
    } catch (err) {
      notify(err?.message || 'No se pudo eliminar el repuesto.', 'error');
    }
  }

  _handleClick(event) {
    const btn = event.target.closest('button[data-action="delete-part"]');
    if (btn) this._handleDelete(Number(btn.dataset.id));
  }

  _clearState() {
    this.stateComponent?.destroy();
    this.stateComponent = null;
    const root = this.container.querySelector('#parts-content-root');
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
