import { escapeHtml, kmToDisplay, displayToKm, roundMoney, toLocalIsoDateTime } from '../../utils/format.js';
import { validateFuelLog } from '../../utils/validators.js';

export class FuelForm {
  constructor(
    container,
    { log = null, vehicles = [], defaultVehicleId = null, distanceUnit = 'km', onSubmit, onCancel } = {}
  ) {
    this.container = container;
    this.log = log;
    this.vehicles = vehicles;
    this.defaultVehicleId = defaultVehicleId;
    this.distanceUnit = distanceUnit;
    this.onSubmit = onSubmit;
    this.onCancel = onCancel;
    this.saving = false;
    this.manualTotal = Boolean(log);
    this.formEl = null;

    this._onSubmit = this._handleSubmit.bind(this);
    this._onCalcInput = this._recalculateTotal.bind(this);
    this._onTotalManual = () => { this.manualTotal = true; };
    this._onVehicleChange = this._syncOdometerHint.bind(this);
    this._onCancel = () => { if (this.onCancel && !this.saving) this.onCancel(); };
  }

  mount() {
    const l = this.log;
    const selectable = this.log
      ? this.vehicles.filter((v) => v.active || v.id === this.log.vehicleId)
      : this.vehicles.filter((v) => v.active);

    const selectedVehicleId = l?.vehicleId ?? this.defaultVehicleId ?? selectable[0]?.id ?? '';
    const selectedVehicle = this.vehicles.find((v) => v.id === Number(selectedVehicleId));
    const displayOdo = l
      ? kmToDisplay(l.odometer, this.distanceUnit)
      : (selectedVehicle ? kmToDisplay(selectedVehicle.odometer, this.distanceUnit) : '');

    this.container.innerHTML = `
      <form id="fuel-form" novalidate>
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label" for="ff-vehicle">Vehículo *</label>
            <select id="ff-vehicle" name="vehicleId" class="form-control" required>
              <option value="">Selecciona un vehículo</option>
              ${selectable.map((v) => `
                <option value="${v.id}" ${v.id === Number(selectedVehicleId) ? 'selected' : ''}>
                  ${escapeHtml(v.alias)} (${escapeHtml(v.brand)} ${escapeHtml(v.model)})
                </option>
              `).join('')}
            </select>
            <span class="form-error" data-error="vehicleId"></span>
          </div>

          <div class="form-group">
            <label class="form-label" for="ff-date">Fecha y hora *</label>
            <input id="ff-date" name="date" type="datetime-local" class="form-control" required value="${escapeHtml(l ? l.date : toLocalIsoDateTime())}" />
            <span class="form-error" data-error="date"></span>
          </div>

          <div class="form-group">
            <label class="form-label" for="ff-odometer">Odómetro (${escapeHtml(this.distanceUnit)}) *</label>
            <input id="ff-odometer" name="odometer" type="number" step="1" min="0" class="form-control" required value="${escapeHtml(displayOdo)}" />
            <span class="form-hint" id="ff-odo-hint"></span>
            <span class="form-error" data-error="odometer"></span>
          </div>

          <div class="form-group">
            <label class="form-label" for="ff-liters">Litros *</label>
            <input id="ff-liters" name="liters" type="number" step="0.01" min="0.01" max="500" class="form-control" required value="${escapeHtml(l?.liters ?? '')}" />
            <span class="form-error" data-error="liters"></span>
          </div>

          <div class="form-group">
            <label class="form-label" for="ff-price">Precio por litro *</label>
            <input id="ff-price" name="pricePerLiter" type="number" step="0.01" min="0" class="form-control" required value="${escapeHtml(l?.pricePerLiter ?? '')}" />
            <span class="form-error" data-error="pricePerLiter"></span>
          </div>

          <div class="form-group">
            <label class="form-label" for="ff-total">Costo total *</label>
            <input id="ff-total" name="totalCost" type="number" step="0.01" min="0" class="form-control" required value="${escapeHtml(l?.totalCost ?? '')}" />
            <span class="form-hint">Calculado automáticamente; editable si la factura difiere.</span>
            <span class="form-error" data-error="totalCost"></span>
          </div>

          <div class="form-group">
            <label class="form-label" for="ff-station">Estación de servicio (opcional)</label>
            <input id="ff-station" name="station" class="form-control" maxlength="60" value="${escapeHtml(l?.station || '')}" placeholder="Ej: E/S Del Lago" />
          </div>

          <div class="form-group" style="justify-content: center;">
            <label class="checkbox-field" for="ff-fulltank">
              <input id="ff-fulltank" name="fullTank" type="checkbox" ${!l || l.fullTank ? 'checked' : ''} />
              <span>Tanque lleno (necesario para rendimiento)</span>
            </label>
          </div>

          <div class="form-group form-group-full">
            <label class="form-label" for="ff-notes">Notas (opcional)</label>
            <textarea id="ff-notes" name="notes" class="form-control" placeholder="Observaciones de la carga">${escapeHtml(l?.notes || '')}</textarea>
          </div>
        </div>

        <div class="form-actions">
          <button type="button" class="btn btn-secondary" data-action="cancel">Cancelar</button>
          <button type="submit" class="btn btn-primary" data-action="submit">
            ${l ? 'Guardar cambios' : 'Registrar carga'}
          </button>
        </div>
      </form>
    `;

    this.formEl = this.container.querySelector('#fuel-form');
    this.formEl.addEventListener('submit', this._onSubmit);
    this.formEl.querySelector('#ff-liters').addEventListener('input', this._onCalcInput);
    this.formEl.querySelector('#ff-price').addEventListener('input', this._onCalcInput);
    this.formEl.querySelector('#ff-total').addEventListener('input', this._onTotalManual);
    this.formEl.querySelector('#ff-vehicle').addEventListener('change', this._onVehicleChange);
    this.formEl.querySelector('[data-action="cancel"]').addEventListener('click', this._onCancel);
    this._syncOdometerHint();
  }

  _syncOdometerHint() {
    const vId = Number(this.formEl.querySelector('#ff-vehicle').value);
    const vehicle = this.vehicles.find((v) => v.id === vId);
    const hint = this.formEl.querySelector('#ff-odo-hint');
    if (vehicle) {
      hint.textContent = `Odómetro actual del vehículo: ${kmToDisplay(vehicle.odometer, this.distanceUnit)} ${this.distanceUnit}`;
      if (!this.log && !this.formEl.querySelector('#ff-odometer').value) {
        this.formEl.querySelector('#ff-odometer').value = kmToDisplay(vehicle.odometer, this.distanceUnit);
      }
    } else {
      hint.textContent = '';
    }
  }

  _recalculateTotal() {
    if (this.manualTotal) return;
    const liters = Number(this.formEl.querySelector('#ff-liters').value);
    const price = Number(this.formEl.querySelector('#ff-price').value);
    if (Number.isFinite(liters) && Number.isFinite(price) && liters >= 0 && price >= 0) {
      this.formEl.querySelector('#ff-total').value = roundMoney(liters * price).toFixed(2);
    }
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
    const vehicleId = Number(fd.get('vehicleId'));
    const vehicle = this.vehicles.find((v) => v.id === vehicleId) || null;
    const rawOdo = String(fd.get('odometer') || '').trim();
    let odometerKm = rawOdo === '' ? NaN : displayToKm(rawOdo, this.distanceUnit);

    if (this.log && rawOdo !== '' && Number(rawOdo) === kmToDisplay(this.log.odometer, this.distanceUnit)) {
      odometerKm = this.log.odometer;
    }

    const payload = {
      vehicleId,
      date: String(fd.get('date') || '').trim(),
      odometer: odometerKm,
      liters: String(fd.get('liters') || '').trim() === '' ? NaN : Number(fd.get('liters')),
      pricePerLiter: String(fd.get('pricePerLiter') || '').trim() === '' ? NaN : Number(fd.get('pricePerLiter')),
      totalCost: String(fd.get('totalCost') || '').trim() === '' ? NaN : Number(fd.get('totalCost')),
      station: String(fd.get('station') || '').trim(),
      fullTank: this.formEl.querySelector('#ff-fulltank').checked,
      notes: String(fd.get('notes') || '').trim()
    };

    const check = validateFuelLog(payload, {
      vehicle,
      existingLog: this.log,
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
      btn.textContent = isSaving ? 'Guardando...' : (this.log ? 'Guardar cambios' : 'Registrar carga');
    }
  }

  destroy() {
    if (this.formEl) {
      this.formEl.removeEventListener('submit', this._onSubmit);
      this.formEl.querySelector('#ff-liters')?.removeEventListener('input', this._onCalcInput);
      this.formEl.querySelector('#ff-price')?.removeEventListener('input', this._onCalcInput);
      this.formEl.querySelector('#ff-total')?.removeEventListener('input', this._onTotalManual);
      this.formEl.querySelector('#ff-vehicle')?.removeEventListener('change', this._onVehicleChange);
      this.formEl.querySelector('[data-action="cancel"]')?.removeEventListener('click', this._onCancel);
    }
    this.container.innerHTML = '';
  }
}