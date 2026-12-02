import { escapeHtml, formatDistance } from '../../utils/format.js';
import { getVehicleAsset } from '../../data/vehicleCatalog.js';

export class VehicleCard {
  constructor(container, { vehicle, distanceUnit = 'km', onEdit, onToggleArchive, onDelete } = {}) {
    this.container = container;
    this.vehicle = vehicle;
    this.distanceUnit = distanceUnit;
    this.onEdit = onEdit;
    this.onToggleArchive = onToggleArchive;
    this.onDelete = onDelete;
    this.el = null;
    this._onClick = this._handleClick.bind(this);
  }

  mount() {
    const v = this.vehicle;
    const imgSrc = v.image || getVehicleAsset(v.type);
    this.el = document.createElement('article');
    this.el.className = `card vehicle-card ${v.active ? '' : 'is-archived'}`;

    this.el.innerHTML = `
      <div class="vehicle-card-media">
        <img src="${escapeHtml(imgSrc)}" alt="Ilustración de ${escapeHtml(v.type)} para ${escapeHtml(v.alias)}" loading="lazy" />
        <span class="vehicle-card-status badge ${v.active ? 'badge-success' : 'badge-neutral'}">
          ${v.active ? 'Activo' : 'Archivado'}
        </span>
      </div>

      <div class="vehicle-card-body">
        <div>
          <h3 class="vehicle-card-title">
            <a href="#vehicle/${v.id}">${escapeHtml(v.alias)}</a>
          </h3>
          <p class="vehicle-card-sub">
            ${escapeHtml(v.brand)} ${escapeHtml(v.model)} · ${escapeHtml(v.year)}
          </p>
        </div>

        <div class="vehicle-specs">
          <span class="badge badge-primary num">${escapeHtml(formatDistance(v.odometer, this.distanceUnit))}</span>
          <span class="badge badge-neutral">${escapeHtml(v.type)}</span>
          <span class="badge badge-info">${escapeHtml(v.fuelType)}</span>
          ${v.plate ? `<span class="badge badge-neutral">Placa: ${escapeHtml(v.plate)}</span>` : ''}
        </div>
      </div>

      <div class="vehicle-card-footer">
        <a href="#vehicle/${v.id}" class="btn btn-primary btn-sm">Ver ficha</a>
        <button type="button" class="btn btn-secondary btn-sm" data-action="edit">Editar</button>
        <button type="button" class="btn btn-secondary btn-sm" data-action="archive">
          ${v.active ? 'Archivar' : 'Reactivar'}
        </button>
        <button type="button" class="btn btn-ghost btn-sm text-danger" data-action="delete">Eliminar</button>
      </div>
    `;

    this.el.addEventListener('click', this._onClick);
    this.container.appendChild(this.el);
  }

  _handleClick(event) {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'edit' && this.onEdit) this.onEdit(this.vehicle);
    if (action === 'archive' && this.onToggleArchive) this.onToggleArchive(this.vehicle);
    if (action === 'delete' && this.onDelete) this.onDelete(this.vehicle);
  }

  destroy() {
    if (this.el) {
      this.el.removeEventListener('click', this._onClick);
      this.el.remove();
      this.el = null;
    }
  }
}