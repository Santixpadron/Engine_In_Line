import { getVehicleAsset } from '../data/vehicleCatalog.js';
import {
  getAllVehicles,
  getVehicleById,
  updateVehicle,
  toggleVehicleActive,
  getVehicleDeleteImpact,
  deleteVehicleCascade
} from '../repositories/vehicleRepository.js';
import { getServicesByVehicle } from '../repositories/serviceRepository.js';
import { getPartsByVehicle } from '../repositories/partRepository.js';
import { getFuelLogsByVehicle, createFuelLog } from '../repositories/fuelRepository.js';
import { calculateFuelPeriodSummary } from '../domain/fuelMetrics.js';
import { buildPartsMap, calculateServiceCosts, getPendingPartsSummary } from '../domain/serviceMetrics.js';
import { buildUnifiedHistory } from '../domain/dashboardMetrics.js';
import { getPreference } from '../storage/preferences.js';
import {
  escapeHtml,
  formatCurrency,
  formatDate,
  formatDistance,
  formatEfficiency,
  roundMoney
} from '../utils/format.js';
import { LoadingState } from '../components/common/LoadingState.js';
import { ErrorState } from '../components/common/ErrorState.js';
import { EmptyState } from '../components/common/EmptyState.js';
import { Modal } from '../components/common/Modal.js';
import { ConfirmDialog } from '../components/common/ConfirmDialog.js';
import { notify } from '../components/common/Toast.js';
import { VehicleForm } from '../components/vehicles/VehicleForm.js';
import { FuelForm } from '../components/fuel/FuelForm.js';

export class VehicleDetailView {
  constructor(container, params, router) {
    this.container = container;
    this.vehicleId = Number(params.id);
    this.router = router;
    this.vehicle = null;
    this.allVehicles = [];
    this.services = [];
    this.parts = [];
    this.fuelLogs = [];
    this.destroyed = false;

    this.stateComponent = null;
    this.emptyHistoryState = null;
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
    this.stateComponent = new LoadingState(this.container, { message: 'Cargando ficha del vehículo...' });
    this.stateComponent.mount();

    if (!Number.isInteger(this.vehicleId) || this.vehicleId <= 0) {
      this._renderNotFound();
      return;
    }

    try {
      const [vehicle, allVehicles, services, parts, fuelLogs] = await Promise.all([
        getVehicleById(this.vehicleId),
        getAllVehicles(),
        getServicesByVehicle(this.vehicleId),
        getPartsByVehicle(this.vehicleId),
        getFuelLogsByVehicle(this.vehicleId)
      ]);
      if (this.destroyed) return;

      if (!vehicle) {
        this._renderNotFound();
        return;
      }

      this.vehicle = vehicle;
      this.allVehicles = allVehicles;
      this.services = services;
      this.parts = parts;
      this.fuelLogs = fuelLogs;

      this._render();
    } catch (err) {
      if (this.destroyed) return;
      this._clearStates();
      this.stateComponent = new ErrorState(this.container, {
        title: 'Error al cargar el vehículo',
        message: err?.message || 'No se pudo leer la ficha del vehículo.',
        onRetry: () => this._loadData()
      });
      this.stateComponent.mount();
    }
  }

  _renderNotFound() {
    this._clearStates();
    this.stateComponent = new ErrorState(this.container, {
      title: 'Vehículo no encontrado',
      message: 'El vehículo solicitado no existe o fue eliminado.',
      showHomeLink: true
    });
    this.stateComponent.mount();
  }

  _render() {
    this._clearStates();
    const v = this.vehicle;
    const unit = getPreference('distanceUnit');
    const partsMap = buildPartsMap(this.parts);

    let completedServicesSpend = 0;
    let completedServicesCount = 0;
    let pendingServicesCount = 0;

    for (const s of this.services) {
      if (s.status === 'completed') {
        completedServicesCount += 1;
        completedServicesSpend += calculateServiceCosts(s, partsMap).totalCost;
      } else {
        pendingServicesCount += 1;
      }
    }

    const fuelSummary = calculateFuelPeriodSummary(this.fuelLogs, this.fuelLogs);
    const pendingParts = getPendingPartsSummary(this.parts, this.services, v.id);
    const totalSpent = roundMoney(completedServicesSpend + fuelSummary.totalCost);

    const timeline = buildUnifiedHistory({
      vehicles: [v],
      services: this.services,
      parts: this.parts,
      fuelLogs: this.fuelLogs
    }).slice(0, 10);

    const imgSrc = v.image || getVehicleAsset(v.type);

    this.container.innerHTML = `
      <button type="button" class="btn btn-ghost btn-sm back-btn" data-action="back">← Volver</button>

      <div class="page-header">
        <div class="page-title-group">
          <h1>${escapeHtml(v.alias)}</h1>
          <p class="page-subtitle">${escapeHtml(v.brand)} ${escapeHtml(v.model)} · ${escapeHtml(v.year)}</p>
        </div>
        <div class="page-actions">
          ${v.active ? `
            <a href="#service/new" class="btn btn-secondary btn-sm">+ Servicio</a>
            <button type="button" class="btn btn-primary btn-sm" data-action="new-fuel">+ Registrar carga</button>
          ` : ''}
          <button type="button" class="btn btn-secondary btn-sm" data-action="edit">Editar</button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="archive">
            ${v.active ? 'Archivar' : 'Reactivar'}
          </button>
          <button type="button" class="btn btn-danger btn-sm" data-action="delete">Eliminar</button>
        </div>
      </div>

      <section class="card" style="margin-bottom: 1.25rem;">
        <div class="card-body">
          <div class="vehicle-detail-hero">
            <div class="vehicle-detail-thumb">
              <img src="${escapeHtml(imgSrc)}" alt="Ilustración de ${escapeHtml(v.type)} para ${escapeHtml(v.alias)}" />
            </div>
            <div>
              <div class="record-badges" style="margin-bottom: 0.6rem;">
                <span class="badge ${v.active ? 'badge-success' : 'badge-neutral'}">${v.active ? 'Activo' : 'Archivado'}</span>
                <span class="badge badge-neutral">${escapeHtml(v.type)}</span>
                <span class="badge badge-info">${escapeHtml(v.fuelType)}</span>
              </div>

              <div class="detail-meta-grid">
                <div class="detail-meta-item">
                  <span class="detail-meta-label">Odómetro actual</span>
                  <span class="detail-meta-value num">${escapeHtml(formatDistance(v.odometer, unit))}</span>
                </div>
                <div class="detail-meta-item">
                  <span class="detail-meta-label">Placa</span>
                  <span class="detail-meta-value">${v.plate ? escapeHtml(v.plate) : 'Sin placa'}</span>
                </div>
                <div class="detail-meta-item">
                  <span class="detail-meta-label">Registrado el</span>
                  <span class="detail-meta-value">${escapeHtml(formatDate(v.createdAt))}</span>
                </div>
                <div class="detail-meta-item">
                  <span class="detail-meta-label">Rendimiento promedio</span>
                  <span class="detail-meta-value num">${escapeHtml(formatEfficiency(fuelSummary.averageEfficiency, unit))}</span>
                </div>
              </div>

              ${v.notes ? `<p class="text-muted" style="margin: 0.85rem 0 0;"><strong>Notas:</strong> ${escapeHtml(v.notes)}</p>` : ''}
            </div>
          </div>
        </div>
      </section>

      <section class="kpi-grid" aria-label="Totales del vehículo">
        <div class="card kpi-card is-highlight">
          <span class="kpi-label">Gasto total acumulado</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(totalSpent))}</span>
          <span class="kpi-sub">Servicios completados + combustible</span>
        </div>
        <div class="card kpi-card">
          <span class="kpi-label">Servicios completados</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(completedServicesSpend))}</span>
          <span class="kpi-sub">${completedServicesCount} completado(s) · ${pendingServicesCount} pendiente(s)</span>
        </div>
        <div class="card kpi-card">
          <span class="kpi-label">Combustible</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(fuelSummary.totalCost))}</span>
          <span class="kpi-sub">${fuelSummary.count} carga(s) registrada(s)</span>
        </div>
        <div class="card kpi-card is-info">
          <span class="kpi-label">Repuestos pendientes</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(pendingParts.totalCost))}</span>
          <span class="kpi-sub">${pendingParts.count} sin asociar (informativo)</span>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h2>Historial reciente del vehículo</h2>
          <a href="#history" class="btn btn-ghost btn-sm">Ver historial completo</a>
        </div>
        <div class="card-body" id="vehicle-history-root"></div>
      </section>
    `;

    const historyRoot = this.container.querySelector('#vehicle-history-root');
    if (timeline.length === 0) {
      this.emptyHistoryState = new EmptyState(historyRoot, {
        icon: '🗂️',
        title: 'Sin historial registrado',
        message: 'Aún no hay servicios ni cargas de combustible para este vehículo.'
      });
      this.emptyHistoryState.mount();
      return;
    }

    historyRoot.innerHTML = `
      <div class="timeline-list">
        ${timeline.map((item) => this._renderTimelineRow(item, unit)).join('')}
      </div>
    `;
  }

  _renderTimelineRow(item, unit) {
    const isService = item.recordType === 'service';
    const isPending = isService && item.status === 'pending';
    const markerClass = isPending ? 'is-pending' : (isService ? 'is-service' : 'is-fuel');
    const href = isService ? `#service/${item.id}` : '#fuel';

    return `
      <article class="card timeline-item">
        <div class="timeline-marker ${markerClass}" aria-hidden="true"></div>
        <div class="timeline-content">
          <div class="record-badges">
            <span class="badge ${isService ? 'badge-primary' : 'badge-info'}">
              ${isService ? (item.serviceType === 'repair' ? 'Reparación' : 'Mantenimiento') : 'Combustible'}
            </span>
            ${isPending ? '<span class="badge badge-warning">Pendiente</span>' : ''}
            ${!isService ? `<span class="badge badge-neutral">${item.status === 'full' ? 'Tanque lleno' : 'Parcial'}</span>` : ''}
          </div>
          <h3 class="record-title">
            <a href="${href}">${escapeHtml(item.title)}</a>
          </h3>
          <div class="record-meta">
            <span>${escapeHtml(formatDate(item.date, { includeTime: true }))}</span>
            <span class="num">${escapeHtml(formatDistance(item.odometer, unit))}</span>
            ${item.place ? `<span>${escapeHtml(item.place)}</span>` : ''}
          </div>
        </div>
        <div class="timeline-side">
          <span class="record-amount num">${escapeHtml(formatCurrency(item.displayCost))}</span>
          ${isPending ? '<span class="text-muted" style="font-size:0.78rem;">No suma al total</span>' : ''}
        </div>
      </article>
    `;
  }

  _openEditModal() {
    this.activeModal?.destroy();
    this.activeModal = new Modal({ title: `Editar vehículo: ${this.vehicle.alias}` });
    this.activeModal.open((bodyEl, modal) => {
      const form = new VehicleForm(bodyEl, {
        vehicle: this.vehicle,
        existingVehicles: this.allVehicles,
        distanceUnit: getPreference('distanceUnit'),
        onCancel: () => modal.close(),
        onSubmit: async (payload) => {
          modal.setLocked(true);
          try {
            await updateVehicle(this.vehicle.id, payload);
            notify('Vehículo actualizado.', 'success');
            modal.setLocked(false);
            modal.close();
            await this._loadData();
          } catch (err) {
            modal.setLocked(false);
            notify(err?.message || 'Error al actualizar.', 'error');
            throw err;
          }
        }
      });
      form.mount();
      return form;
    });
  }

  _openFuelModal() {
    this.activeModal?.destroy();
    this.activeModal = new Modal({ title: `Registrar carga — ${this.vehicle.alias}` });
    this.activeModal.open((bodyEl, modal) => {
      const form = new FuelForm(bodyEl, {
        vehicles: this.allVehicles,
        defaultVehicleId: this.vehicle.id,
        distanceUnit: getPreference('distanceUnit'),
        onCancel: () => modal.close(),
        onSubmit: async (payload) => {
          modal.setLocked(true);
          try {
            await createFuelLog(payload);
            notify('Carga de combustible registrada.', 'success');
            modal.setLocked(false);
            modal.close();
            await this._loadData();
          } catch (err) {
            modal.setLocked(false);
            notify(err?.message || 'Error al registrar la carga.', 'error');
            throw err;
          }
        }
      });
      form.mount();
      return form;
    });
  }

  async _handleArchive() {
    try {
      const updated = await toggleVehicleActive(this.vehicle.id);
      notify(updated.active ? 'Vehículo reactivado.' : 'Vehículo archivado.', 'info');
      await this._loadData();
    } catch (err) {
      notify(err?.message || 'No se pudo cambiar el estado.', 'error');
    }
  }

  async _handleDelete() {
    try {
      const impact = await getVehicleDeleteImpact(this.vehicle.id);
      if (this.destroyed) return;
      this.activeConfirm?.destroy();
      this.activeConfirm = new ConfirmDialog({
        title: `Eliminar "${this.vehicle.alias}"`,
        message: 'Se eliminarán permanentemente el vehículo y todos sus registros relacionados:',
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
      await deleteVehicleCascade(this.vehicle.id);
      notify('Vehículo eliminado en cascada.', 'success');
      this.router.navigate('#vehicles');
    } catch (err) {
      notify(err?.message || 'No se pudo eliminar el vehículo.', 'error');
    }
  }

  _handleClick(event) {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'back') this.router.back('#vehicles');
    if (action === 'edit') this._openEditModal();
    if (action === 'new-fuel') this._openFuelModal();
    if (action === 'archive') this._handleArchive();
    if (action === 'delete') this._handleDelete();
  }

  _clearStates() {
    this.stateComponent?.destroy();
    this.stateComponent = null;
    this.emptyHistoryState?.destroy();
    this.emptyHistoryState = null;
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