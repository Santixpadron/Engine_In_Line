import { getVehicleById } from '../repositories/vehicleRepository.js';
import { getPartById, getServiceForPart, deletePart } from '../repositories/partRepository.js';
import { escapeHtml, formatCurrency, formatDate } from '../utils/format.js';
import { LoadingState } from '../components/common/LoadingState.js';
import { ErrorState } from '../components/common/ErrorState.js';
import { ConfirmDialog } from '../components/common/ConfirmDialog.js';
import { notify } from '../components/common/Toast.js';

export class PartDetailView {
  constructor(container, params, router) {
    this.container = container;
    this.partId = Number(params.id);
    this.router = router;
    this.part = null;
    this.vehicle = null;
    this.service = null;
    this.destroyed = false;

    this.stateComponent = null;
    this.activeConfirm = null;
    this._onClick = this._handleClick.bind(this);
  }

  async mount() {
    this.container.addEventListener('click', this._onClick);
    await this._loadData();
  }

  async _loadData() {
    this._clearState();
    this.stateComponent = new LoadingState(this.container, { message: 'Cargando detalle del repuesto...' });
    this.stateComponent.mount();

    if (!Number.isInteger(this.partId) || this.partId <= 0) {
      this._renderNotFound();
      return;
    }

    try {
      const [part, service] = await Promise.all([
        getPartById(this.partId),
        getServiceForPart(this.partId)
      ]);
      if (this.destroyed) return;

      if (!part) {
        this._renderNotFound();
        return;
      }

      const vehicle = part.vehicleId ? await getVehicleById(part.vehicleId) : null;
      if (this.destroyed) return;

      this.part = part;
      this.service = service;
      this.vehicle = vehicle;
      this._render();
    } catch (err) {
      if (this.destroyed) return;
      this._clearState();
      this.stateComponent = new ErrorState(this.container, {
        title: 'Error al cargar repuesto',
        message: err?.message || 'No se pudo consultar el repuesto.',
        onRetry: () => this._loadData()
      });
      this.stateComponent.mount();
    }
  }

  _renderNotFound() {
    this._clearState();
    this.stateComponent = new ErrorState(this.container, {
      title: 'Repuesto no encontrado',
      message: 'El repuesto solicitado no existe o fue eliminado.',
      showHomeLink: true
    });
    this.stateComponent.mount();
  }

  _render() {
    this._clearState();
    const p = this.part;
    const s = this.service;

    this.container.innerHTML = `
      <button type="button" class="btn btn-ghost btn-sm back-btn" data-action="back">← Volver</button>

      <div class="page-header">
        <div class="page-title-group">
          <h1>${escapeHtml(p.name)}</h1>
          <p class="page-subtitle">${escapeHtml(p.category)} · Registrado el ${escapeHtml(formatDate(p.date))}</p>
        </div>
        <div class="page-actions">
          <a href="#part/${p.id}/edit" class="btn btn-secondary btn-sm">Editar</a>
          <button type="button" class="btn btn-danger btn-sm" data-action="delete-part">Eliminar</button>
        </div>
      </div>

      <section class="card">
        <div class="card-header">
          <h2>Detalles del artículo</h2>
          <span class="badge ${s ? 'badge-success' : 'badge-warning'}">
            ${s ? `Asociado a Servicio #${s.id}` : 'Pendiente (sin servicio)'}
          </span>
        </div>
        <div class="card-body stack">
          <div class="detail-meta-grid" style="margin-top: 0;">
            <div class="detail-meta-item">
              <span class="detail-meta-label">Vehículo</span>
              <span class="detail-meta-value">
                ${this.vehicle ? `<a href="#vehicle/${this.vehicle.id}">${escapeHtml(this.vehicle.alias)}</a>` : 'Sin vehículo asignado'}
              </span>
            </div>
            <div class="detail-meta-item">
              <span class="detail-meta-label">Cantidad</span>
              <span class="detail-meta-value num">${p.quantity}</span>
            </div>
            <div class="detail-meta-item">
              <span class="detail-meta-label">Costo unitario</span>
              <span class="detail-meta-value num">${escapeHtml(formatCurrency(p.unitCost))}</span>
            </div>
            <div class="detail-meta-item">
              <span class="detail-meta-label">Costo total contabilizado</span>
              <span class="detail-meta-value num">${escapeHtml(formatCurrency(p.totalCost))}</span>
            </div>
            <div class="detail-meta-item">
              <span class="detail-meta-label">Marca</span>
              <span class="detail-meta-value">${p.brand ? escapeHtml(p.brand) : '—'}</span>
            </div>
            <div class="detail-meta-item">
              <span class="detail-meta-label">Número de parte</span>
              <span class="detail-meta-value">${p.partNumber ? escapeHtml(p.partNumber) : '—'}</span>
            </div>
            <div class="detail-meta-item">
              <span class="detail-meta-label">Proveedor</span>
              <span class="detail-meta-value">${p.supplier ? escapeHtml(p.supplier) : '—'}</span>
            </div>
            <div class="detail-meta-item">
              <span class="detail-meta-label">Servicio asociado</span>
              <span class="detail-meta-value">
                ${s ? `<a href="#service/${s.id}">Servicio #${s.id} (${escapeHtml(s.category)})</a>` : 'Ninguno (asócialo desde un servicio)'}
              </span>
            </div>
          </div>

          ${p.notes ? `<div><strong>Notas:</strong><p class="text-muted" style="margin:0.25rem 0 0;">${escapeHtml(p.notes)}</p></div>` : ''}
        </div>
      </section>
    `;
  }

  async _handleDelete() {
    this.activeConfirm?.destroy();
    this.activeConfirm = new ConfirmDialog({
      title: `Eliminar "${this.part.name}"`,
      message: '¿Deseas eliminar este repuesto permanentemente?',
      impactItems: this.service
        ? [`Se quitará automáticamente del Servicio #${this.service.id}.`]
        : ['El repuesto no está asociado a ningún servicio.'],
      confirmText: 'Eliminar',
      danger: true
    });
    const { confirmed } = await this.activeConfirm.open();
    if (!confirmed || this.destroyed) return;

    try {
      await deletePart(this.part.id);
      notify('Repuesto eliminado.', 'success');
      this.router.navigate('#parts');
    } catch (err) {
      notify(err?.message || 'Error al eliminar el repuesto.', 'error');
    }
  }

  _handleClick(event) {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    if (btn.dataset.action === 'back') this.router.back('#parts');
    if (btn.dataset.action === 'delete-part') this._handleDelete();
  }

  _clearState() {
    this.stateComponent?.destroy();
    this.stateComponent = null;
  }

  destroy() {
    this.destroyed = true;
    this.container.removeEventListener('click', this._onClick);
    this._clearState();
    this.activeConfirm?.destroy();
    this.container.innerHTML = '';
  }
}
