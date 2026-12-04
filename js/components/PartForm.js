import { PART_CATEGORIES } from '../data/vehicleCatalog.js';
import { getAllVehicles } from '../data/fleetRepository.js';
import { getPartById, createPart, updatePart } from '../data/maintenanceRepository.js';
import { escapeHtml, roundMoney, todayLocalIso, validatePart } from '../data/utils.js';
import { LoadingState } from './LoadingState.js';
import { ErrorState } from './ErrorState.js';
import { notify } from './Toast.js';

export class PartForm {
 constructor(
   container,
   { mode = 'modal', part = null, partId = null, vehicles = [], lockedVehicleId = null, router = null, onSubmit = null, onCancel = null } = {}
 ) {
   this.container = container;
   this.mode = mode;
   this.part = part;
   this.partId = partId ? Number(partId) : null;
   this.vehicles = vehicles;
   this.lockedVehicleId = lockedVehicleId;
   this.router = router;
   this.onSubmit = onSubmit;
   this.onCancel = onCancel;
   this.saving = false;
   this.manualTotal = Boolean(part);
   this.destroyed = false;
   this.stateComponent = null;
   this.formEl = null;

   this._onSubmit = this._handleSubmit.bind(this);
   this._onCalcInput = this._recalculateTotal.bind(this);
   this._onTotalManual = () => { this.manualTotal = true; };
   this._onClick = this._handleClick.bind(this);
 }

 async mount() {
   this.container.addEventListener('click', this._onClick);
   if (this.mode === 'page') {
     await this._loadPageData();
   } else {
     this._renderForm(this.container);
   }
 }

 async _loadPageData() {
   this._clearState();
   this.stateComponent = new LoadingState(this.container, { message: 'Cargando formulario de repuesto...' });
   this.stateComponent.mount();

   try {
     const [vehicles, part] = await Promise.all([
       getAllVehicles(),
       this.partId ? getPartById(this.partId) : Promise.resolve(null)
     ]);
     if (this.destroyed) return;

     if (this.partId && !part) {
       this._clearState();
       this.stateComponent = new ErrorState(this.container, {
         title: 'Repuesto no encontrado',
         message: 'El repuesto solicitado no existe.',
         showHomeLink: true
       });
       this.stateComponent.mount();
       return;
     }

     this.vehicles = vehicles;
     this.part = part;
     this.manualTotal = Boolean(part);
     this._clearState();

     this.container.innerHTML = `
       <button type="button" class="btn btn-ghost btn-sm back-btn" data-action="cancel">← Volver</button>
       <div class="page-header">
         <div class="page-title-group">
           <h1>${part ? `Editar repuesto #${part.id}` : 'Registrar repuesto'}</h1>
           <p class="page-subtitle">Puedes registrarlo sin servicio; quedará pendiente hasta asociarlo.</p>
         </div>
       </div>
       <section class="card"><div class="card-body" id="part-form-mount"></div></section>
     `;

     this._renderForm(this.container.querySelector('#part-form-mount'));
   } catch (err) {
     if (this.destroyed) return;
     this._clearState();
     this.stateComponent = new ErrorState(this.container, {
       title: 'Error al cargar formulario',
       message: err?.message || 'No se pudo inicializar el formulario.',
       onRetry: () => this._loadPageData()
     });
     this.stateComponent.mount();
   }
 }

 _renderForm(targetEl) {
   const p = this.part;
   const isLocked = this.lockedVehicleId !== null && this.lockedVehicleId !== undefined;
   const selectedVehicleId = isLocked ? Number(this.lockedVehicleId) : (p?.vehicleId ?? '');
   const selectable = p || isLocked
     ? this.vehicles.filter((v) => v.active || v.id === Number(selectedVehicleId))
     : this.vehicles.filter((v) => v.active);

   targetEl.innerHTML = `
     <form id="part-form" novalidate>
       <div class="form-grid">
         <div class="form-group">
           <label class="form-label" for="pf-name">Nombre del repuesto *</label>
           <input id="pf-name" name="name" class="form-control" maxlength="60" required value="${escapeHtml(p?.name || '')}" placeholder="Ej: Filtro de aceite" />
           <span class="form-error" data-error="name"></span>
         </div>

         <div class="form-group">
           <label class="form-label" for="pf-category">Categoría *</label>
           <select id="pf-category" name="category" class="form-control" required>
             ${PART_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${p?.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
           </select>
           <span class="form-error" data-error="category"></span>
         </div>

         <div class="form-group">
           <label class="form-label" for="pf-vehicle">Vehículo ${isLocked ? '(fijado por el servicio)' : '(opcional)'}</label>
           <select id="pf-vehicle" name="vehicleId" class="form-control" ${isLocked ? 'disabled' : ''}>
             <option value="">Sin vehículo asignado</option>
             ${selectable.map((v) => `
               <option value="${v.id}" ${v.id === Number(selectedVehicleId) ? 'selected' : ''}>
                 ${escapeHtml(v.alias)} (${escapeHtml(v.brand)} ${escapeHtml(v.model)})
               </option>
             `).join('')}
           </select>
           <span class="form-error" data-error="vehicleId"></span>
         </div>

         <div class="form-group">
           <label class="form-label" for="pf-date">Fecha de compra/instalación *</label>
           <input id="pf-date" name="date" type="date" class="form-control" required value="${escapeHtml(p?.date || todayLocalIso())}" />
           <span class="form-error" data-error="date"></span>
         </div>

         <div class="form-group">
           <label class="form-label" for="pf-brand">Marca (opcional)</label>
           <input id="pf-brand" name="brand" class="form-control" maxlength="40" value="${escapeHtml(p?.brand || '')}" placeholder="Ej: Bosch, Brembo" />
         </div>

         <div class="form-group">
           <label class="form-label" for="pf-partnumber">Número de parte (opcional)</label>
           <input id="pf-partnumber" name="partNumber" class="form-control" maxlength="40" value="${escapeHtml(p?.partNumber || '')}" placeholder="Ej: 90915-YZZF2" />
         </div>

         <div class="form-group">
           <label class="form-label" for="pf-qty">Cantidad *</label>
           <input id="pf-qty" name="quantity" type="number" step="1" min="1" class="form-control" required value="${escapeHtml(p?.quantity ?? 1)}" />
           <span class="form-error" data-error="quantity"></span>
         </div>

         <div class="form-group">
           <label class="form-label" for="pf-unit">Costo unitario *</label>
           <input id="pf-unit" name="unitCost" type="number" step="0.01" min="0" class="form-control" required value="${escapeHtml(p?.unitCost ?? 0)}" />
           <span class="form-error" data-error="unitCost"></span>
         </div>

         <div class="form-group">
           <label class="form-label" for="pf-total">Costo total *</label>
           <input id="pf-total" name="totalCost" type="number" step="0.01" min="0" class="form-control" required value="${escapeHtml(p?.totalCost ?? 0)}" />
           <span class="form-hint">Se contabiliza este monto (editable si la factura difiere).</span>
           <span class="form-error" data-error="totalCost"></span>
         </div>

         <div class="form-group">
           <label class="form-label" for="pf-supplier">Proveedor (opcional)</label>
           <input id="pf-supplier" name="supplier" class="form-control" maxlength="60" value="${escapeHtml(p?.supplier || '')}" placeholder="Ej: Repuestos Central" />
         </div>

         <div class="form-group form-group-full">
           <label class="form-label" for="pf-notes">Notas (opcional)</label>
           <textarea id="pf-notes" name="notes" class="form-control" placeholder="Garantía, factura u observaciones">${escapeHtml(p?.notes || '')}</textarea>
         </div>
       </div>

       <div class="form-actions">
         <button type="button" class="btn btn-secondary" data-action="cancel">Cancelar</button>
         <button type="submit" class="btn btn-primary" data-action="submit">
           ${p ? 'Guardar cambios' : 'Registrar repuesto'}
         </button>
       </div>
     </form>
   `;

   this.formEl = targetEl.querySelector('#part-form');
   this.formEl.addEventListener('submit', this._onSubmit);
   this.formEl.querySelector('#pf-qty').addEventListener('input', this._onCalcInput);
   this.formEl.querySelector('#pf-unit').addEventListener('input', this._onCalcInput);
   this.formEl.querySelector('#pf-total').addEventListener('input', this._onTotalManual);
 }

 _recalculateTotal() {
   if (this.manualTotal) return;
   const qty = Number(this.formEl.querySelector('#pf-qty').value);
   const unit = Number(this.formEl.querySelector('#pf-unit').value);
   if (Number.isFinite(qty) && Number.isFinite(unit) && qty >= 0 && unit >= 0) {
     this.formEl.querySelector('#pf-total').value = roundMoney(qty * unit).toFixed(2);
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

 _handleClick(event) {
   if (!event.target.closest('[data-action="cancel"]') || this.saving) return;
   if (this.mode === 'page') {
     this.router?.back(this.partId ? `#part/${this.partId}` : '#parts');
   } else {
     this.onCancel?.();
   }
 }

 async _handleSubmit(event) {
   event.preventDefault();
   if (this.saving) return;

   const fd = new FormData(this.formEl);
   const rawVehicleId = this.lockedVehicleId ?? fd.get('vehicleId');
   const vehicleId = rawVehicleId ? Number(rawVehicleId) : null;
   const vehicle = vehicleId ? this.vehicles.find((v) => v.id === vehicleId) || null : null;

   const payload = {
     vehicleId,
     name: String(fd.get('name') || '').trim(),
     category: fd.get('category'),
     date: String(fd.get('date') || '').trim(),
     brand: String(fd.get('brand') || '').trim(),
     partNumber: String(fd.get('partNumber') || '').trim(),
     quantity: String(fd.get('quantity') || '').trim() === '' ? NaN : Number(fd.get('quantity')),
     unitCost: String(fd.get('unitCost') || '').trim() === '' ? NaN : Number(fd.get('unitCost')),
     totalCost: String(fd.get('totalCost') || '').trim() === '' ? NaN : Number(fd.get('totalCost')),
     supplier: String(fd.get('supplier') || '').trim(),
     notes: String(fd.get('notes') || '').trim()
   };

   const check = validatePart(payload, { vehicle, isNew: !this.part && !this.lockedVehicleId });
   if (!check.valid) { this._showErrors(check.errors); return; }

   this._showErrors({});
   this._setSaving(true);
   try {
     if (this.mode === 'page') {
       if (this.part) {
         await updatePart(this.part.id, payload);
         notify('Repuesto actualizado.', 'success');
         this.router?.navigate(`#part/${this.part.id}`);
       } else {
         const created = await createPart(payload);
         notify('Repuesto registrado en estado pendiente.', 'success');
         this.router?.navigate(`#part/${created.id}`);
       }
     } else {
       await this.onSubmit(payload);
     }
   } catch (err) {
     if (err?.fieldErrors) this._showErrors(err.fieldErrors);
     if (this.mode === 'page') notify(err?.message || 'No se pudo guardar el repuesto.', 'error');
   } finally {
     this._setSaving(false);
   }
 }

 _setSaving(isSaving) {
   this.saving = isSaving;
   const btn = this.formEl?.querySelector('[data-action="submit"]');
   if (btn) {
     btn.disabled = isSaving;
     btn.textContent = isSaving ? 'Guardando...' : (this.part ? 'Guardar cambios' : 'Registrar repuesto');
   }
 }

 _clearState() {
   this.stateComponent?.destroy();
   this.stateComponent = null;
 }

 destroy() {
   this.destroyed = true;
   this.container.removeEventListener('click', this._onClick);
   this._clearState();
   if (this.formEl) {
     this.formEl.removeEventListener('submit', this._onSubmit);
     this.formEl.querySelector('#pf-qty')?.removeEventListener('input', this._onCalcInput);
     this.formEl.querySelector('#pf-unit')?.removeEventListener('input', this._onCalcInput);
     this.formEl.querySelector('#pf-total')?.removeEventListener('input', this._onTotalManual);
   }
   this.container.innerHTML = '';
 }
}
