import { getAllVehicles } from '../repositories/vehicleRepository.js';
import { getPartById, createPart, updatePart } from '../repositories/partRepository.js';
import { LoadingState } from '../components/common/LoadingState.js';
import { ErrorState } from '../components/common/ErrorState.js';
import { notify } from '../components/common/Toast.js';
import { PartForm } from '../components/parts/PartForm.js';

export class PartFormView {
  constructor(container, params, router) {
    this.container = container;
    this.partId = params?.id ? Number(params.id) : null;
    this.router = router;
    this.destroyed = false;
    this.stateComponent = null;
    this.partForm = null;
    this._onClick = this._handleClick.bind(this);
  }

  async mount() {
    this.container.addEventListener('click', this._onClick);
    await this._loadData();
  }

  async _loadData() {
    this._clear();
    this.stateComponent = new LoadingState(this.container, { message: 'Cargando formulario de repuesto...' });
    this.stateComponent.mount();

    try {
      const [vehicles, part] = await Promise.all([
        getAllVehicles(),
        this.partId ? getPartById(this.partId) : Promise.resolve(null)
      ]);
      if (this.destroyed) return;

      if (this.partId && !part) {
        this._clear();
        this.stateComponent = new ErrorState(this.container, {
          title: 'Repuesto no encontrado',
          message: 'El repuesto solicitado no existe.',
          showHomeLink: true
        });
        this.stateComponent.mount();
        return;
      }

      this._clear();
      this.container.innerHTML = `
        <button type="button" class="btn btn-ghost btn-sm back-btn" data-action="back">← Volver</button>
        <div class="page-header">
          <div class="page-title-group">
            <h1>${part ? `Editar repuesto #${part.id}` : 'Registrar repuesto'}</h1>
            <p class="page-subtitle">Puedes registrarlo sin servicio; quedará como repuesto pendiente hasta asociarlo.</p>
          </div>
        </div>
        <section class="card">
          <div class="card-body" id="part-form-root"></div>
        </section>
      `;

      const formRoot = this.container.querySelector('#part-form-root');
      this.partForm = new PartForm(formRoot, {
        part,
        vehicles,
        onCancel: () => this.router.back(this.partId ? `#part/${this.partId}` : '#parts'),
        onSubmit: async (payload) => {
          try {
            if (part) {
              await updatePart(part.id, payload);
              notify('Repuesto actualizado.', 'success');
              this.router.navigate(`#part/${part.id}`);
            } else {
              const created = await createPart(payload);
              notify('Repuesto registrado en estado pendiente.', 'success');
              this.router.navigate(`#part/${created.id}`);
            }
          } catch (err) {
            notify(err?.message || 'No se pudo guardar el repuesto.', 'error');
            throw err;
          }
        }
      });
      this.partForm.mount();
    } catch (err) {
      if (this.destroyed) return;
      this._clear();
      this.stateComponent = new ErrorState(this.container, {
        title: 'Error al cargar formulario',
        message: err?.message || 'No se pudo preparar el formulario.',
        onRetry: () => this._loadData()
      });
      this.stateComponent.mount();
    }
  }

  _handleClick(event) {
    if (event.target.closest('button[data-action="back"]')) {
      this.router.back(this.partId ? `#part/${this.partId}` : '#parts');
    }
  }

  _clear() {
    this.stateComponent?.destroy();
    this.stateComponent = null;
    this.partForm?.destroy();
    this.partForm = null;
  }

  destroy() {
    this.destroyed = true;
    this.container.removeEventListener('click', this._onClick);
    this._clear();
    this.container.innerHTML = '';
  }
}
