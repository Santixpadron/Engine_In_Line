import { SERVICE_TYPES, SERVICE_CATEGORIES, SERVICE_STATUSES } from '../data/vehicleCatalog.js';
import { getAllVehicles } from '../repositories/vehicleRepository.js';
import { getServiceById, createService, updateService } from '../repositories/serviceRepository.js';
import { getPreference } from '../storage/preferences.js';
import {
  escapeHtml,
  kmToDisplay,
  displayToKm,
  formatCurrency,
  roundMoney,
  toLocalIsoDateTime
} from '../utils/format.js';
import { validateService, hasDuplicateLaborWarning } from '../utils/serviceValidators.js';
import { LoadingState } from '../components/common/LoadingState.js';
import { ErrorState } from '../components/common/ErrorState.js';
import { EmptyState } from '../components/common/EmptyState.js';
import { notify } from '../components/common/Toast.js';

export class ServiceFormView {
  constructor(container, params, router) {
    this.container = container;
    this.serviceId = params?.id ? Number(params.id) : null;
    this.router = router;
    this.vehicles = [];
    this.service = null;
    this.tasks = [{ name: '', cost: 0, notes: '' }];
    this.saving = false;
    this.destroyed = false;
    this.stateComponent = null;

    this._onClick = this._handleClick.bind(this);
    this._onInput = this._handleInput.bind(this);
    this._onSubmit = this._handleSubmit.bind(this);
  }

  async mount() {
    this.container.addEventListener('click', this._onClick);
    this.container.addEventListener('input', this._onInput);
    this.container.addEventListener('change', this._onInput);
    this.container.addEventListener('submit', this._onSubmit);
    await this._loadData();
  }

  async _loadData() {
    this._clearState();
    this.stateComponent = new LoadingState(this.container, { message: 'Preparando formulario de servicio...' });
    this.stateComponent.mount();

    try {
      const [vehicles, service] = await Promise.all([
        getAllVehicles(),
        this.serviceId ? getServiceById(this.serviceId) : Promise.resolve(null)
      ]);
      if (this.destroyed) return;

      if (this.serviceId && !service) {
        this._clearState();
        this.stateComponent = new ErrorState(this.container, {
          title: 'Servicio no encontrado',
          message: 'El servicio que intentas editar no existe.',
          showHomeLink: true
        });
        this.stateComponent.mount();
        return;
      }

      this.vehicles = vehicles;
      this.service = service;
      this.tasks = service?.tasks?.length
        ? service.tasks.map((t) => ({ name: t.name, cost: t.cost, notes: t.notes || '' }))
        : [{ name: '', cost: 0, notes: '' }];

      const activeVehicles = vehicles.filter((v) => v.active);
      if (!service && activeVehicles.length === 0) {
        this._clearState();
        this.stateComponent = new EmptyState(this.container, {
          icon: '🚗',
          title: 'No hay vehículos activos',
          message: 'Agrega o reactiva un vehículo antes de registrar un servicio.',
          actionLabel: 'Ir a Vehículos',
          actionHref: '#vehicles'
        });
        this.stateComponent.mount();
        return;
      }

      this._renderForm();
    } catch (err) {
      if (this.destroyed) return;
      this._clearState();
      this.stateComponent = new ErrorState(this.container, {
        title: 'Error al cargar el formulario',
        message: err?.message || 'No se pudo inicializar el formulario.',
        onRetry: () => this._loadData()
      });
      this.stateComponent.mount();
    }
  }

  _renderForm() {
    this._clearState();
    const s = this.service;
    const unit = getPreference('distanceUnit');
    const selectable = s
      ? this.vehicles.filter((v) => v.active || v.id === s.vehicleId)
      : this.vehicles.filter((v) => v.active);

    const selectedVehicleId = s?.vehicleId ?? selectable[0]?.id ?? '';
    const selectedVehicle = this.vehicles.find((v) => v.id === Number(selectedVehicleId));
    const displayOdo = s
      ? kmToDisplay(s.odometer, unit)
      : (selectedVehicle ? kmToDisplay(selectedVehicle.odometer, unit) : '');

    this.container.innerHTML = `
      <button type="button" class="btn btn-ghost btn-sm back-btn" data-action="back">← Volver</button>

      <div class="page-header">
        <div class="page-title-group">
          <h1>${s ? `Editar servicio #${s.id}` : 'Registrar servicio'}</h1>
          <p class="page-subtitle">Registra mantenimientos o reparaciones con tareas manuales. Los repuestos se asocian desde el detalle.</p>
        </div>
      </div>

      <form id="service-form" class="card" novalidate>
        <div class="card-body stack">
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="sf-vehicle">Vehículo *</label>
              <select id="sf-vehicle" name="vehicleId" class="form-control" required>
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
              <label class="form-label" for="sf-type">Tipo *</label>
              <select id="sf-type" name="type" class="form-control" required>
                ${SERVICE_TYPES.map((t) => `<option value="${t.value}" ${s?.type === t.value ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
              </select>
              <span class="form-error" data-error="type"></span>
            </div>

            <div class="form-group">
              <label class="form-label" for="sf-category">Categoría *</label>
              <select id="sf-category" name="category" class="form-control" required>
                ${SERVICE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${s?.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
              </select>
              <span class="form-error" data-error="category"></span>
            </div>

            <div class="form-group">
              <label class="form-label" for="sf-status">Estado *</label>
              <select id="sf-status" name="status" class="form-control" required>
                ${SERVICE_STATUSES.map((st) => `<option value="${st.value}" ${(s?.status || 'completed') === st.value ? 'selected' : ''}>${escapeHtml(st.label)}</option>`).join('')}
              </select>
              <span class="form-hint">Los servicios pendientes admiten fecha futura y no suman a los totales.</span>
            </div>

            <div class="form-group">
              <label class="form-label" for="sf-date">Fecha y hora *</label>
              <input id="sf-date" name="date" type="datetime-local" class="form-control" required value="${escapeHtml(s ? s.date : toLocalIsoDateTime())}" />
              <span class="form-error" data-error="date"></span>
            </div>

            <div class="form-group">
              <label class="form-label" for="sf-odometer">Odómetro (${escapeHtml(unit)}) *</label>
              <input id="sf-odometer" name="odometer" type="number" step="1" min="0" class="form-control" required value="${escapeHtml(displayOdo)}" />
              <span class="form-hint" id="sf-odo-hint"></span>
              <span class="form-error" data-error="odometer"></span>
            </div>

            <div class="form-group">
              <label class="form-label" for="sf-workshop">Taller o lugar (opcional)</label>
              <input id="sf-workshop" name="workshop" class="form-control" maxlength="60" value="${escapeHtml(s?.workshop || '')}" placeholder="Ej: Taller Don Pedro" />
            </div>

            <div class="form-group">
              <label class="form-label" for="sf-labor">Mano de obra adicional</label>
              <input id="sf-labor" name="laborCost" type="number" step="0.01" min="0" class="form-control" value="${escapeHtml(s?.laborCost ?? 0)}" />
              <span class="form-hint">Registra mano de obra aquí o dentro de las tareas, no en ambos.</span>
              <span class="form-error" data-error="laborCost"></span>
            </div>

            <div class="form-group form-group-full">
              <label class="form-label" for="sf-description">Descripción del trabajo o falla</label>
              <textarea id="sf-description" name="description" class="form-control" placeholder="Resumen del trabajo o falla detectada">${escapeHtml(s?.description || '')}</textarea>
            </div>
          </div>

          <div id="sf-labor-warning"></div>

          <div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 0.5rem;">
              <h2 style="margin:0; font-size:1.05rem;">Tareas realizadas</h2>
              <button type="button" class="btn btn-secondary btn-sm" data-action="add-task">+ Agregar tarea</button>
            </div>
            <span class="form-error" data-error="content" style="display:block; margin-bottom:0.5rem;"></span>
            <div id="sf-tasks-root" class="tasks-editor"></div>
          </div>

          <div class="form-group">
            <label class="form-label" for="sf-notes">Notas generales (opcional)</label>
            <textarea id="sf-notes" name="notes" class="form-control" placeholder="Observaciones adicionales">${escapeHtml(s?.notes || '')}</textarea>
          </div>

          <div class="card" style="padding: 0.9rem 1rem; background: var(--surface-alt);">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <strong>Subtotal estimado (tareas + mano de obra):</strong>
              <strong id="sf-subtotal" class="num" style="font-size:1.1rem;"></strong>
            </div>
            <span class="form-hint">Al guardar podrás registrar o asociar repuestos desde la vista de detalle.</span>
          </div>

          <div class="form-actions">
            <button type="button" class="btn btn-secondary" data-action="back">Cancelar</button>
            <button type="submit" class="btn btn-primary" data-action="submit">
              ${s ? 'Guardar cambios' : 'Guardar servicio'}
            </button>
          </div>
        </div>
      </form>
    `;

    this._renderTasks();
    this._syncOdometerHint();
    this._updateLiveTotals();
  }

  _renderTasks() {
    const root = this.container.querySelector('#sf-tasks-root');
    if (!root) return;

    root.innerHTML = this.tasks.map((task, idx) => `
      <div class="task-row" data-task-index="${idx}">
        <div class="form-group">
          <label class="form-label" for="task-name-${idx}">Tarea #${idx + 1}</label>
          <input id="task-name-${idx}" data-task-field="name" class="form-control" maxlength="80" value="${escapeHtml(task.name)}" placeholder="Ej: Cambio de aceite" />
          <span class="form-error" data-error="task_${idx}_name"></span>
        </div>
        <div class="form-group">
          <label class="form-label" for="task-cost-${idx}">Costo</label>
          <input id="task-cost-${idx}" data-task-field="cost" type="number" step="0.01" min="0" class="form-control" value="${escapeHtml(task.cost)}" />
          <span class="form-error" data-error="task_${idx}_cost"></span>
        </div>
        <div class="form-group">
          <label class="form-label" for="task-notes-${idx}">Notas</label>
          <input id="task-notes-${idx}" data-task-field="notes" class="form-control" maxlength="100" value="${escapeHtml(task.notes)}" placeholder="Opcional" />
        </div>
        <div style="padding-top: 1.65rem;">
          <button type="button" class="btn btn-ghost btn-sm text-danger" data-action="remove-task" data-index="${idx}" aria-label="Quitar tarea ${idx + 1}">
            ✕
          </button>
        </div>
      </div>
    `).join('');
  }

  _syncTasksFromDom() {
    const rows = this.container.querySelectorAll('.task-row');
    this.tasks = [...rows].map((row) => ({
      name: row.querySelector('[data-task-field="name"]')?.value || '',
      cost: row.querySelector('[data-task-field="cost"]')?.value ?? 0,
      notes: row.querySelector('[data-task-field="notes"]')?.value || ''
    }));
  }

  _syncOdometerHint() {
    const vSelect = this.container.querySelector('#sf-vehicle');
    const hint = this.container.querySelector('#sf-odo-hint');
    if (!vSelect || !hint) return;
    const unit = getPreference('distanceUnit');
    const vehicle = this.vehicles.find((v) => v.id === Number(vSelect.value));
    if (vehicle) {
      hint.textContent = `Odómetro actual: ${kmToDisplay(vehicle.odometer, unit)} ${unit}`;
    } else {
      hint.textContent = '';
    }
  }

  _updateLiveTotals() {
    this._syncTasksFromDom();
    const labor = Number(this.container.querySelector('#sf-labor')?.value || 0);
    const tasksSum = this.tasks.reduce((sum, t) => sum + (Number(t.cost) || 0), 0);
    const subtotalEl = this.container.querySelector('#sf-subtotal');
    if (subtotalEl) {
      subtotalEl.textContent = formatCurrency(roundMoney(tasksSum + (Number.isFinite(labor) ? labor : 0)));
    }

    const warnRoot = this.container.querySelector('#sf-labor-warning');
    if (warnRoot) {
      warnRoot.innerHTML = hasDuplicateLaborWarning(this.tasks, labor)
        ? `<div class="alert alert-warning" role="status">Advertencia: registraste "mano de obra" en una tarea y también en el campo de Mano de obra adicional. Revisa para no duplicar el costo.</div>`
        : '';
    }
  }

  _showErrors(errors = {}) {
    const form = this.container.querySelector('#service-form');
    if (!form) return;
    form.querySelectorAll('.form-error').forEach((el) => { el.textContent = ''; });
    form.querySelectorAll('.form-control').forEach((el) => el.classList.remove('is-invalid'));

    for (const [key, msg] of Object.entries(errors)) {
      const errEl = form.querySelector(`[data-error="${key}"]`);
      if (errEl) errEl.textContent = msg;
      const inputEl = form.querySelector(`[name="${key}"]`);
      if (inputEl) inputEl.classList.add('is-invalid');
    }
  }

  _handleClick(event) {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;

    if (btn.dataset.action === 'back') {
      this.router.back(this.serviceId ? `#service/${this.serviceId}` : '#services');
    } else if (btn.dataset.action === 'add-task') {
      this._syncTasksFromDom();
      this.tasks.push({ name: '', cost: 0, notes: '' });
      this._renderTasks();
      this._updateLiveTotals();
    } else if (btn.dataset.action === 'remove-task') {
      this._syncTasksFromDom();
      const idx = Number(btn.dataset.index);
      this.tasks.splice(idx, 1);
      if (this.tasks.length === 0) this.tasks.push({ name: '', cost: 0, notes: '' });
      this._renderTasks();
      this._updateLiveTotals();
    }
  }

  _handleInput(event) {
    if (event.target.id === 'sf-vehicle') {
      this._syncOdometerHint();
      if (!this.service) {
        const v = this.vehicles.find((item) => item.id === Number(event.target.value));
        const odoInput = this.container.querySelector('#sf-odometer');
        if (v && odoInput) odoInput.value = kmToDisplay(v.odometer, getPreference('distanceUnit'));
      }
    }
    this._updateLiveTotals();
  }

  async _handleSubmit(event) {
    event.preventDefault();
    if (this.saving) return;

    const form = this.container.querySelector('#service-form');
    const fd = new FormData(form);
    const unit = getPreference('distanceUnit');
    const vehicleId = Number(fd.get('vehicleId'));
    const vehicle = this.vehicles.find((v) => v.id === vehicleId) || null;

    const rawOdo = String(fd.get('odometer') || '').trim();
    let odometerKm = rawOdo === '' ? NaN : displayToKm(rawOdo, unit);
    if (this.service && rawOdo !== '' && Number(rawOdo) === kmToDisplay(this.service.odometer, unit)) {
      odometerKm = this.service.odometer;
    }

    this._syncTasksFromDom();
    const payload = {
      vehicleId,
      type: fd.get('type'),
      category: fd.get('category'),
      status: fd.get('status'),
      date: String(fd.get('date') || '').trim(),
      odometer: odometerKm,
      workshop: String(fd.get('workshop') || '').trim(),
      description: String(fd.get('description') || '').trim(),
      laborCost: String(fd.get('laborCost') || '').trim() === '' ? 0 : Number(fd.get('laborCost')),
      tasks: this.tasks.map((t) => ({
        name: String(t.name || '').trim(),
        cost: String(t.cost ?? '').trim() === '' ? 0 : Number(t.cost),
        notes: String(t.notes || '').trim()
      })),
      notes: String(fd.get('notes') || '').trim()
    };

    const check = validateService(payload, {
      vehicle,
      existingService: this.service,
      distanceUnit: unit
    });
    if (!check.valid) {
      this._showErrors(check.errors);
      return;
    }

    this._showErrors({});
    this._setSaving(true);
    try {
      if (this.service) {
        await updateService(this.service.id, payload);
        notify('Servicio actualizado correctamente.', 'success');
        this.router.navigate(`#service/${this.service.id}`);
      } else {
        const created = await createService(payload);
        notify('Servicio registrado. Ahora puedes asociar o registrar repuestos.', 'success');
        this.router.navigate(`#service/${created.id}`);
      }
    } catch (err) {
      if (err?.fieldErrors) this._showErrors(err.fieldErrors);
      notify(err?.message || 'No se pudo guardar el servicio.', 'error');
    } finally {
      this._setSaving(false);
    }
  }

  _setSaving(isSaving) {
    this.saving = isSaving;
    const btn = this.container.querySelector('[data-action="submit"]');
    if (btn) {
      btn.disabled = isSaving;
      btn.textContent = isSaving ? 'Guardando...' : (this.service ? 'Guardar cambios' : 'Guardar servicio');
    }
  }

  _clearState() {
    this.stateComponent?.destroy();
    this.stateComponent = null;
  }

  destroy() {
    this.destroyed = true;
    this.container.removeEventListener('click', this._onClick);
    this.container.removeEventListener('input', this._onInput);
    this.container.removeEventListener('change', this._onInput);
    this.container.removeEventListener('submit', this._onSubmit);
    this._clearState();
    this.container.innerHTML = '';
  }
}
