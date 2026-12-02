import { VEHICLE_CATALOG, VEHICLE_TYPES, FUEL_TYPES } from '../../data/vehicleCatalog.js';
import { escapeHtml, kmToDisplay, displayToKm } from '../../utils/format.js';
import { validateVehicle } from '../../utils/validators.js';

export class VehicleForm {
  constructor(
    container,
    { vehicle = null, existingVehicles = [], distanceUnit = 'km', onSubmit, onCancel } = {}
  ) {
    this.container = container;
    this.vehicle = vehicle;
    this.existingVehicles = existingVehicles;
    this.distanceUnit = distanceUnit;
    this.onSubmit = onSubmit;
    this.onCancel = onCancel;
    this.saving = false;
    this.formEl = null;

    this._onSubmit = this._handleSubmit.bind(this);
    this._onBrandInput = this._updateModelList.bind(this);
    this._onCancel = () => { if (this.onCancel && !this.saving) this.onCancel(); };
  }

  mount() {
    const v = this.vehicle || {};
    const maxYear = new Date().getFullYear() + 1;
    const displayOdo = this.vehicle ? kmToDisplay(v.odometer, this.distanceUnit) : '';
    const brandOptions = Object.keys(VEHICLE_CATALOG)
      .map((b) => `<option value="${escapeHtml(b)}"></option>`)
      .join('');

    this.container.innerHTML = `
      <form id="vehicle-form" novalidate>
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label" for="vf-alias">Alias *</label>
            <input id="vf-alias" name="alias" class="form-control" maxlength="40" required value="${escapeHtml(v.alias || '')}" placeholder="Ej: El Corolla" />
            <span class="form-error" data-error="alias"></span>
          </div>

          <div class="form-group">
            <label class="form-label" for="vf-plate">Placa (opcional)</label>
            <input id="vf-plate" name="plate" class="form-control" maxlength="12" value="${escapeHtml(v.plate || '')}" placeholder="Ej: AB123CD" />
            <span class="form-error" data-error="plate"></span>
          </div>

          <div class="form-group">
            <label class="form-label" for="vf-brand">Marca *</label>
            <input id="vf-brand" name="brand" class="form-control" list="vf-brand-list" maxlength="40" required value="${escapeHtml(v.brand || '')}" placeholder="Elige o escribe una marca" />
            <datalist id="vf-brand-list">${brandOptions}</datalist>
            <span class="form-error" data-error="brand"></span>
          </div>

          <div class="form-group">
            <label class="form-label" for="vf-model">Modelo *</label>
            <input id="vf-model" name="model" class="form-control" list="vf-model-list" maxlength="40" required value="${escapeHtml(v.model || '')}" placeholder="Elige o escribe un modelo" />
            <datalist id="vf-model-list"></datalist>
            <span class="form-error" data-error="model"></span>
          </div>

          <div class="form-group">
            <label class="form-label" for="vf-year">Año *</label>
            <input id="vf-year" name="year" type="number" class="form-control" min="1950" max="${maxYear}" required value="${escapeHtml(v.year ?? new Date().getFullYear())}" />
            <span class="form-error" data-error="year"></span>
          </div>

          <div class="form-group">
            <label class="form-label" for="vf-odometer">Odómetro actual (${escapeHtml(this.distanceUnit)}) *</label>
            <input id="vf-odometer" name="odometer" type="number" step="1" min="0" class="form-control" required value="${escapeHtml(displayOdo)}" />
            <span class="form-hint">Se almacena en km; el odómetro nunca puede disminuir.</span>
            <span class="form-error" data-error="odometer"></span>
          </div>

          <div class="form-group">
            <label class="form-label" for="vf-type">Tipo de vehículo *</label>
            <select id="vf-type" name="type" class="form-control" required>
              ${VEHICLE_TYPES.map((t) => `<option value="${escapeHtml(t)}" ${v.type === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('')}
            </select>
            <span class="form-error" data-error="type"></span>
          </div>

          <div class="form-group">
            <label class="form-label" for="vf-fuel">Combustible *</label>
            <select id="vf-fuel" name="fuelType" class="form-control" required>
              ${FUEL_TYPES.map((f) => `<option value="${escapeHtml(f)}" ${v.fuelType === f ? 'selected' : ''}>${escapeHtml(f)}</option>`).join('')}
            </select>
            <span class="form-error" data-error="fuelType"></span>
          </div>

          <div class="form-group form-group-full">
            <label class="form-label" for="vf-notes">Notas (opcional)</label>
            <textarea id="vf-notes" name="notes" class="form-control" placeholder="Observaciones generales del vehículo">${escapeHtml(v.notes || '')}</textarea>
          </div>
        </div>

        <div class="form-actions">
          <button type="button" class="btn btn-secondary" data-action="cancel">Cancelar</button>
          <button type="submit" class="btn btn-primary" data-action="submit">
            ${this.vehicle ? 'Guardar cambios' : 'Agregar vehículo'}
          </button>
        </div>
      </form>
    `;

    this.formEl = this.container.querySelector('#vehicle-form');
    this.formEl.addEventListener('submit', this._onSubmit);
    this.formEl.querySelector('#vf-brand').addEventListener('input', this._onBrandInput);
    this.formEl.querySelector('[data-action="cancel"]').addEventListener('click', this._onCancel);
    this._updateModelList();
  }

  _updateModelList() {
    const brandVal = this.formEl.querySelector('#vf-brand').value.trim();
    const matchedBrand = Object.keys(VEHICLE_CATALOG).find(
      (b) => b.toLowerCase() === brandVal.toLowerCase()
    );
    const models = matchedBrand ? VEHICLE_CATALOG[matchedBrand] : [];
    const listEl = this.formEl.querySelector('#vf-model-list');
    listEl.innerHTML = models.map((m) => `<option value="${escapeHtml(m)}"></option>`).join('');
  }

  _showErrors(errors = {}) {
    this.formEl.querySelectorAll('.form-error').forEach((el) => { el.textContent = ''; });
    this.formEl.querySelectorAll('.form-control').forEach((el) => el.classList.remove('is-invalid'));

    for (const [field, msg] of Object.entries(errors)) {
      const errEl = this.formEl.querySelector(`[data-error="${field}"]`);
      const inputEl = this.formEl.querySelector(`[name="${field}"]`);
      if (errEl) errEl.textContent = msg;
      if (inputEl) inputEl.classList.add('is-invalid');
    }
  }

  async _handleSubmit(event) {
    event.preventDefault();
    if (this.saving) return;

    const fd = new FormData(this.formEl);
    const rawOdo = String(fd.get('odometer') || '').trim();
    let odometerKm = rawOdo === '' ? NaN : displayToKm(rawOdo, this.distanceUnit);

    // Evita pérdida por redondeo si el usuario no cambió el valor mostrado en millas
    if (this.vehicle && rawOdo !== '' && Number(rawOdo) === kmToDisplay(this.vehicle.odometer, this.distanceUnit)) {
      odometerKm = this.vehicle.odometer;
    }

    const payload = {
      alias: String(fd.get('alias') || '').trim(),
      brand: String(fd.get('brand') || '').trim(),
      model: String(fd.get('model') || '').trim(),
      year: String(fd.get('year') || '').trim() === '' ? NaN : Number(fd.get('year')),
      plate: String(fd.get('plate') || '').trim().toUpperCase(),
      type: fd.get('type'),
      fuelType: fd.get('fuelType'),
      odometer: odometerKm,
      notes: String(fd.get('notes') || '').trim()
    };

    const check = validateVehicle(payload, {
      existingVehicle: this.vehicle,
      existingVehicles: this.existingVehicles,
      distanceUnit: this.distanceUnit
    });
    if (!check.valid) {
      this._showErrors(check.errors);
      return;
    }

    this._showErrors({});
    this._setSaving(true);
    try {
      await this.onSubmit(payload);
    } catch (err) {
      if (err?.fieldErrors) this._showErrors(err.fieldErrors);
    } finally {
      this._setSaving(false);
    }
  }

  _setSaving(isSaving) {
    this.saving = isSaving;
    const btn = this.formEl?.querySelector('[data-action="submit"]');
    if (btn) {
      btn.disabled = isSaving;
      btn.textContent = isSaving ? 'Guardando...' : (this.vehicle ? 'Guardar cambios' : 'Agregar vehículo');
    }
  }

  destroy() {
    if (this.formEl) {
      this.formEl.removeEventListener('submit', this._onSubmit);
      this.formEl.querySelector('#vf-brand')?.removeEventListener('input', this._onBrandInput);
      this.formEl.querySelector('[data-action="cancel"]')?.removeEventListener('click', this._onCancel);
    }
    this.container.innerHTML = '';
  }
}