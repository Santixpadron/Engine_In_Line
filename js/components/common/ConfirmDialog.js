import { escapeHtml } from '../../utils/format.js';
import { Modal } from './Modal.js';

export class ConfirmDialog {
  constructor({
    title = 'Confirmar acción',
    message = '',
    impactItems = [],
    confirmText = 'Confirmar',
    cancelText = 'Cancelar',
    danger = true,
    requireKeyword = '',
    checkboxLabel = ''
  } = {}) {
    this.options = {
      title,
      message,
      impactItems,
      confirmText,
      cancelText,
      danger,
      requireKeyword,
      checkboxLabel
    };
    this.modal = null;
  }

  open() {
    return new Promise((resolve) => {
      let resolved = false;
      const finish = (result) => {
        if (resolved) return;
        resolved = true;
        resolve(result);
      };

      const {
        title,
        message,
        impactItems,
        confirmText,
        cancelText,
        danger,
        requireKeyword,
        checkboxLabel
      } = this.options;

      const impactHtml = impactItems.length
        ? `<ul class="confirm-impact-list">${impactItems.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>`
        : '';

      const keywordHtml = requireKeyword
        ? `
          <div class="form-group" style="margin-top: 0.9rem;">
            <label class="form-label" for="confirm-keyword-input">
              Escribe <strong>${escapeHtml(requireKeyword)}</strong> para habilitar la confirmación
            </label>
            <input id="confirm-keyword-input" class="form-control" type="text" autocomplete="off" />
          </div>
        `
        : '';

      const checkboxHtml = checkboxLabel
        ? `
          <label class="checkbox-field" style="margin-top: 0.9rem;">
            <input id="confirm-extra-check" type="checkbox" checked />
            <span>${escapeHtml(checkboxLabel)}</span>
          </label>
        `
        : '';

      this.modal = new Modal({
        title,
        size: 'sm',
        onClose: () => finish({ confirmed: false, checked: false })
      });

      this.modal.open((bodyEl) => {
        bodyEl.innerHTML = `
          <p style="margin-top: 0;">${escapeHtml(message)}</p>
          ${impactHtml}
          ${keywordHtml}
          ${checkboxHtml}
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" data-action="cancel">${escapeHtml(cancelText)}</button>
            <button
              type="button"
              class="btn ${danger ? 'btn-danger' : 'btn-primary'}"
              data-action="confirm"
              ${requireKeyword ? 'disabled' : ''}
            >
              ${escapeHtml(confirmText)}
            </button>
          </div>
        `;

        const confirmBtn = bodyEl.querySelector('[data-action="confirm"]');
        const cancelBtn = bodyEl.querySelector('[data-action="cancel"]');
        const keywordInput = bodyEl.querySelector('#confirm-keyword-input');
        const extraCheck = bodyEl.querySelector('#confirm-extra-check');

        if (keywordInput) {
          keywordInput.addEventListener('input', () => {
            confirmBtn.disabled = keywordInput.value.trim() !== requireKeyword;
          });
        }

        cancelBtn.addEventListener('click', () => {
          this.modal.close();
        });

        confirmBtn.addEventListener('click', () => {
          const checked = extraCheck ? extraCheck.checked : false;
          finish({ confirmed: true, checked });
          this.modal.destroy();
        });
      });
    });
  }

  destroy() {
    if (this.modal) {
      this.modal.destroy();
      this.modal = null;
    }
  }
}