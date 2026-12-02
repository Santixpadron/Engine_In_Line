import { getAllVehicles } from '../repositories/vehicleRepository.js';
import {
  getAllServices,
  getServiceById,
  toggleServiceStatus,
  deleteService,
  attachPartToService,
  detachPartFromService,
  createAndAttachPartToService
} from '../repositories/serviceRepository.js';
import { getAllParts } from '../repositories/partRepository.js';
import { buildPartsMap, buildPartToServiceMap, calculateServiceCosts } from '../domain/serviceMetrics.js';
import { getPreference } from '../storage/preferences.js';
import { escapeHtml, formatCurrency, formatDate, formatDistance } from '../utils/format.js';
import { LoadingState } from '../components/common/LoadingState.js';
import { EmptyState } from '../components/common/EmptyState.js';
import { ErrorState } from '../components/common/ErrorState.js';
import { Modal } from '../components/common/Modal.js';
import { ConfirmDialog } from '../components/common/ConfirmDialog.js';
import { notify } from '../components/common/Toast.js';
import { PartForm } from '../components/parts/PartForm.js';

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

    if (!Number.isInteger(this.serviceId) || this.serviceId <= 0) {
      this._renderNotFound();
      return;
    }

    try {
      const [service, vehicles, allServices, allParts] = await Promise.all([
        getServiceById(this.serviceId),
        getAllVehicles(),
        getAllServices(),
        getAllParts()
      ]);
      if (this.destroyed) return;

      if (!service) {
        this._renderNotFound();
        return;
      }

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
        title: 'Error al cargar el servicio',
        message: err?.message || 'No se pudo obtener la información del servicio.',
        onRetry: () => this._loadData()
      });
      this.stateComponent.mount();
    }
  }

  _renderNotFound() {
    this._clearStates();
    this.stateComponent = new ErrorState(this.container, {
      title: 'Servicio no encontrado',
      message: 'El servicio solicitado no existe o fue eliminado.',
      showHomeLink: true
    });
    this.stateComponent.mount();
  }

  _render() {
    this._clearStates();
    const s = this.service;
    const unit = getPreference('distanceUnit');
    const partsMap = buildPartsMap(this.allParts);
    const partOwners = buildPartToServiceMap(this.allServices);
    const costs = calculateServiceCosts(s, partsMap);
    const isPending = s.status === 'pending';

    // Repuestos candidatos: del mismo vehículo o sin vehículo, excluyendo los ya asociados a este servicio
    const currentSet = new Set(s.partIds || []);
    const candidateParts = this.allParts.filter((p) => {
      if (currentSet.has(p.id)) return false;
      return p.vehicleId === null || p.vehicleId === undefined || p.vehicleId === s.vehicleId;
    });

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
          <button type="button" class="btn btn-secondary btn-sm" data-action="toggle-status">
            ${isPending ? 'Marcar como completado' : 'Marcar como pendiente'}
          </button>
          <a href="#service/${s.id}/edit" class="btn btn-secondary btn-sm">Editar</a>
          <button type="button" class="btn btn-danger btn-sm" data-action="delete-service">Eliminar</button>
        </div>
      </div>

      ${isPending ? `
        <div class="alert alert-warning" style="margin-bottom: 1rem;">
          Este servicio está marcado como <strong>Pendiente</strong>: ni el servicio ni sus repuestos suman a los totales del Resumen hasta que se complete.
        </div>
      ` : ''}

      <div class="grid-2" style="margin-bottom: 1.25rem;">
        <section class="card">
          <div class="card-header">
            <h2>Información general</h2>
            <span class="badge ${isPending ? 'badge-warning' : 'badge-success'}">
              ${isPending ? 'Pendiente' : 'Completado'}
            </span>
          </div>
          <div class="card-body stack">
            <div class="detail-meta-grid" style="margin-top:0;">
              <div class="detail-meta-item">
                <span class="detail-meta-label">Odómetro</span>
                <span class="detail-meta-value num">${escapeHtml(formatDistance(s.odometer, unit))}</span>
              </div>
              <div class="detail-meta-item">
                <span class="detail-meta-label">Taller</span>
                <span class="detail-meta-value">${s.workshop ? escapeHtml(s.workshop) : 'Por cuenta propia'}</span>
              </div>
              <div class="detail-meta-item">
                <span class="detail-meta-label">Fecha finalización</span>
                <span class="detail-meta-value">${s.completedAt ? escapeHtml(formatDate(s.completedAt, { includeTime: true })) : '—'}</span>
              </div>
            </div>
            ${s.description ? `<div><strong>Descripción:</strong><p style="margin:0.25rem 0 0;">${escapeHtml(s.description)}</p></div>` : ''}
            ${s.notes ? `<div><strong>Notas:</strong><p class="text-muted" style="margin:0.25rem 0 0;">${escapeHtml(s.notes)}</p></div>` : ''}
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h2>Desglose de costos</h2>
          </div>
          <div class="card-body cost-breakdown">
            <div class="cost-row">
              <span>Tareas realizadas (${(s.tasks || []).length})</span>
              <strong class="num">${escapeHtml(formatCurrency(costs.tasksTotal))}</strong>
            </div>
            <div class="cost-row">
              <span>Repuestos asociados (${costs.associatedParts.length})</span>
              <strong class="num">${escapeHtml(formatCurrency(costs.partsTotal))}</strong>
            </div>
            <div class="cost-row">
              <span>Mano de obra adicional</span>
              <strong class="num">${escapeHtml(formatCurrency(costs.laborCost))}</strong>
            </div>
            <div class="cost-total-row">
              <span>Costo total del servicio</span>
              <span class="num">${escapeHtml(formatCurrency(costs.totalCost))}</span>
            </div>
            <span class="form-hint">Cada repuesto asociado se contabiliza una sola vez por su costo total registrado.</span>
          </div>
        </section>
      </div>

      <section class="card" style="margin-bottom: 1.25rem;">
        <div class="card-header">
          <h2>Tareas realizadas</h2>
        </div>
        <div class="card-body">
          ${(s.tasks || []).length === 0
            ? '<p class="text-muted" style="margin:0;">No se detallaron tareas individuales; el servicio se respalda en su descripción.</p>'
            : `
              <div class="associated-parts-grid">
                ${s.tasks.map((t) => `
                  <div class="associated-part-item">
                    <div>
                      <strong>${escapeHtml(t.name)}</strong>
                      ${t.notes ? `<div class="text-muted" style="font-size:0.84rem;">${escapeHtml(t.notes)}</div>` : ''}
                    </div>
                    <strong class="num">${escapeHtml(formatCurrency(t.cost))}</strong>
                  </div>
                `).join('')}
              </div>
            `
          }
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h2>Repuestos utilizados</h2>
          <button type="button" class="btn btn-primary btn-sm" data-action="register-part">
            + Registrar repuesto
          </button>
        </div>
        <div class="card-body stack">
          ${candidateParts.length > 0 ? `
            <div style="display:flex; flex-wrap:wrap; gap:0.6rem; align-items:flex-end;">
              <div class="form-group" style="flex:1; min-width:220px;">
                <label class="form-label" for="attach-part-select">Asociar repuesto existente</label>
                <select id="attach-part-select" class="form-control">
                  <option value="">Selecciona un repuesto...</option>
                  ${candidateParts.map((p) => {
                    const owner = partOwners.get(p.id);
                    const suffix = owner ? ` [Asociado a Servicio #${owner.id}]` : ' [Pendiente]';
                    return `<option value="${p.id}">${escapeHtml(p.name)} — ${escapeHtml(formatCurrency(p.totalCost))}${escapeHtml(suffix)}</option>`;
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
        message: 'Registra un repuesto nuevo directamente desde aquí o asocia uno existente.',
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
              <div class="text-muted" style="font-size:0.84rem;">
                ${escapeHtml(p.category)} · Cant: ${p.quantity}
                ${p.brand ? ` · ${escapeHtml(p.brand)}` : ''}
                ${p.supplier ? ` · ${escapeHtml(p.supplier)}` : ''}
              </div>
            </div>
            <div class="page-actions">
              <strong class="num">${escapeHtml(formatCurrency(p.totalCost))}</strong>
              <button type="button" class="btn btn-ghost btn-sm text-danger" data-action="detach-part" data-part-id="${p.id}">
                Desasociar
              </button>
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
        vehicles: this.vehicles,
        lockedVehicleId: this.service.vehicleId,
        onCancel: () => modal.close(),
        onSubmit: async (payload) => {
          modal.setLocked(true);
          try {
            await createAndAttachPartToService(this.service.id, payload);
            notify('Repuesto registrado y asociado al servicio.', 'success');
            modal.setLocked(false);
            modal.close();
            await this._loadData();
          } catch (err) {
            modal.setLocked(false);
            notify(err?.message || 'No se pudo registrar el repuesto.', 'error');
            throw err;
          }
        }
      });
      form.mount();
      return form;
    });
  }

  async _handleAttachSelectedPart() {
    const select = this.container.querySelector('#attach-part-select');
    const partId = Number(select?.value);
    if (!partId) {
      notify('Selecciona un repuesto para asociar.', 'warning');
      return;
    }

    const owners = buildPartToServiceMap(this.allServices);
    const currentOwner = owners.get(partId);

    if (currentOwner && currentOwner.id !== this.service.id) {
      this.activeConfirm?.destroy();
      this.activeConfirm = new ConfirmDialog({
        title: 'Repuesto ya asociado a otro servicio',
        message: `Este repuesto pertenece actualmente al Servicio #${currentOwner.id}. Un repuesto solo puede pertenecer a un servicio a la vez.`,
        impactItems: [
          `Se desasociará del Servicio #${currentOwner.id} (descontando su monto de aquel servicio).`,
          `Se asociará al Servicio #${this.service.id}.`
        ],
        confirmText: 'Desasociar y mover aquí',
        danger: true
      });
      const { confirmed } = await this.activeConfirm.open();
      if (!confirmed || this.destroyed) return;

      try {
        await detachPartFromService(currentOwner.id, partId);
        await attachPartToService(this.service.id, partId);
        notify('Repuesto movido y asociado a este servicio.', 'success');
        await this._loadData();
      } catch (err) {
        notify(err?.message || 'No se pudo mover el repuesto.', 'error');
      }
      return;
    }

    try {
      await attachPartToService(this.service.id, partId);
      notify('Repuesto asociado al servicio.', 'success');
      await this._loadData();
    } catch (err) {
      notify(err?.message || 'No se pudo asociar el repuesto.', 'error');
    }
  }

  async _handleDetachPart(partId) {
    const part = this.allParts.find((p) => p.id === partId);
    this.activeConfirm?.destroy();
    this.activeConfirm = new ConfirmDialog({
      title: 'Desasociar repuesto',
      message: `¿Deseas desasociar "${part?.name || `Repuesto #${partId}`}" de este servicio?`,
      impactItems: [
        'El repuesto no se elimina: volverá a estado pendiente.',
        'Su costo se descontará automáticamente del total de este servicio.'
      ],
      confirmText: 'Desasociar',
      danger: true
    });
    const { confirmed } = await this.activeConfirm.open();
    if (!confirmed || this.destroyed) return;

    try {
      await detachPartFromService(this.service.id, partId);
      notify('Repuesto desasociado y devuelto a pendiente.', 'info');
      await this._loadData();
    } catch (err) {
      notify(err?.message || 'No se pudo desasociar el repuesto.', 'error');
    }
  }

  async _handleToggleStatus() {
    try {
      const updated = await toggleServiceStatus(this.service.id);
      notify(
        updated.status === 'completed'
          ? 'Servicio completado. Fecha de finalización registrada.'
          : 'Servicio marcado como pendiente.',
        'info'
      );
      await this._loadData();
    } catch (err) {
      notify(err?.message || 'No se pudo cambiar el estado.', 'error');
    }
  }

  async _handleDeleteService() {
    const partsCount = (this.service.partIds || []).length;
    this.activeConfirm?.destroy();
    this.activeConfirm = new ConfirmDialog({
      title: `Eliminar servicio #${this.service.id}`,
      message: '¿Confirmas la eliminación de este servicio?',
      impactItems: [
        partsCount > 0
          ? `${partsCount} repuesto(s) asociado(s) se conservarán en estado pendiente.`
          : 'Sin repuestos asociados.',
        'El odómetro del vehículo se recalculará automáticamente.'
      ],
      confirmText: 'Eliminar servicio',
      danger: true
    });
    const { confirmed } = await this.activeConfirm.open();
    if (!confirmed || this.destroyed) return;

    try {
      await deleteService(this.service.id);
      notify('Servicio eliminado.', 'success');
      this.router.navigate('#services');
    } catch (err) {
      notify(err?.message || 'Error al eliminar el servicio.', 'error');
    }
  }

  _handleClick(event) {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'back') this.router.back('#services');
    if (action === 'register-part') this._openRegisterPartModal();
    if (action === 'attach-part') this._handleAttachSelectedPart();
    if (action === 'detach-part') this._handleDetachPart(Number(btn.dataset.partId));
    if (action === 'toggle-status') this._handleToggleStatus();
    if (action === 'delete-service') this._handleDeleteService();
  }

  _clearStates() {
    this.stateComponent?.destroy();
    this.stateComponent = null;
    this.emptyPartsState?.destroy();
    this.emptyPartsState = null;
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
