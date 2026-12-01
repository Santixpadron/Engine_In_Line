import { escapeHtml } from '../../utils/format.js';

export class FilterBar {
  constructor(container, { fields = [], values = {}, onChange, onReset, showReset = true } = {}) {
    this.container = container;
    this.fields = fields;
    this.values = { ...values };
    this.onChange = onChange;
    this.onReset = onReset;
    this.showReset = showReset;
    this._uid = `fb-${Math.random().toString(36).slice(2, 7)}`;

    this._onInput = this._handleFieldEvent.bind(this);
    this._onChange = this._handleFieldEvent.bind(this);
    this._onClick = this._handleClick.bind(this);
  }

  mount() {
    this.render();
    this.container.addEventListener('input', this._onInput);
    this.container.addEventListener('change', this._onChange);
    this.container.addEventListener('click', this._onClick);
  }

  updateFields(fields, values = this.values) {
    this.fields = fields;
    this.values = { ...values };
    this.render();
  }

  render() {
    const fieldsHtml = this.fields
      .filter((f) => !f.hidden)
      .map((field) => {
        const id = `${this._uid}-${field.name}`;
        const val = this.values[field.name] ?? '';

        if (field.type === 'select') {
          const opts = (field.options || [])
            .map((opt) => {
              const value = typeof opt === 'object' ? opt.value : opt;
              const label = typeof opt === 'object' ? opt.label : opt;
              return `<option value="${escapeHtml(value)}" ${String(val) === String(value) ? 'selected' : ''}>${escapeHtml(label)}</option>`;
            })
            .join('');
          return `
            <div class="form-group">
              <label class="form-label" for="${id}">${escapeHtml(field.label)}</label>
              <select id="${id}" name="${escapeHtml(field.name)}" class="form-control">${opts}</select>
            </div>
          `;
        }

        return `
          <div class="form-group">
            <label class="form-label" for="${id}">${escapeHtml(field.label)}</label>
            <input
              id="${id}"
              name="${escapeHtml(field.name)}"
              type="${escapeHtml(field.type || 'text')}"
              class="form-control"
              value="${escapeHtml(val)}"
              placeholder="${escapeHtml(field.placeholder || '')}"
            />
          </div>
        `;
      })
      .join('');

    this.container.innerHTML = `
      <section class="filter-bar" aria-label="Filtros de búsqueda">
        <div class="filter-grid">
          ${fieldsHtml}
          ${this.showReset ? `
            <div class="filter-actions">
              <button type="button" class="btn btn-secondary" data-action="reset-filters">Limpiar filtros</button>
            </div>
          ` : ''}
        </div>
      </section>
    `;
  }

  _handleFieldEvent(event) {
    const target = event.target;
    if (!target.name) return;
    if (event.type === 'input' && target.tagName === 'SELECT') return;
    if (event.type === 'change' && target.type === 'text') return;

    this.values[target.name] = target.value;
    if (typeof this.onChange === 'function') {
      this.onChange({ ...this.values }, target.name);
    }
  }

  _handleClick(event) {
    if (!event.target.closest('[data-action="reset-filters"]')) return;
    const defaults = {};
    for (const f of this.fields) {
      defaults[f.name] = f.defaultValue ?? '';
    }
    this.values = defaults;
    this.render();
    if (typeof this.onReset === 'function') {
      this.onReset({ ...this.values });
    } else if (typeof this.onChange === 'function') {
      this.onChange({ ...this.values }, null);
    }
  }

  destroy() {
    this.container.removeEventListener('input', this._onInput);
    this.container.removeEventListener('change', this._onChange);
    this.container.removeEventListener('click', this._onClick);
    this.container.innerHTML = '';
  }
}
