import { escapeHtml } from '../../utils/format.js';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export class Modal {
  constructor({ title = '', size = 'md', onClose = null, root = null } = {}) {
    this.title = title;
    this.size = size;
    this.onClose = onClose;
    this.root = root || document.getElementById('modal-root');
    this.backdropEl = null;
    this.bodyEl = null;
    this.childComponent = null;
    this.locked = false;
    this._previousFocus = null;
    this._titleId = `modal-title-${Math.random().toString(36).slice(2, 9)}`;

    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onBackdropClick = this._handleBackdropClick.bind(this);
  }

  open(content) {
    this._previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    this.backdropEl = document.createElement('div');
    this.backdropEl.className = 'modal-backdrop';
    this.backdropEl.innerHTML = `
      <div
        class="modal-dialog ${this.size === 'sm' ? 'modal-sm' : ''}"
        role="dialog"
        aria-modal="true"
        aria-labelledby="${this._titleId}"
        tabindex="-1"
      >
        <div class="modal-header">
          <h2 id="${this._titleId}" class="modal-title">${escapeHtml(this.title)}</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-action="close-modal" aria-label="Cerrar diálogo">
            ✕
          </button>
        </div>
        <div class="modal-body"></div>
      </div>
    `;

    this.bodyEl = this.backdropEl.querySelector('.modal-body');

    if (typeof content === 'string') {
      this.bodyEl.innerHTML = content;
    } else if (content instanceof Node) {
      this.bodyEl.appendChild(content);
    } else if (typeof content === 'function') {
      const maybeChild = content(this.bodyEl, this);
      if (maybeChild && typeof maybeChild.destroy === 'function') {
        this.childComponent = maybeChild;
      }
    }

    this.root.appendChild(this.backdropEl);
    this.backdropEl.addEventListener('click', this._onBackdropClick);
    document.addEventListener('keydown', this._onKeyDown);

    this._focusFirst();
    return this;
  }

  setLocked(isLocked) {
    this.locked = Boolean(isLocked);
    const closeBtn = this.backdropEl?.querySelector('[data-action="close-modal"]');
    if (closeBtn) closeBtn.disabled = this.locked;
  }

  _focusFirst() {
    const dialog = this.backdropEl?.querySelector('.modal-dialog');
    if (!dialog) return;
    const focusables = [...dialog.querySelectorAll(FOCUSABLE_SELECTOR)];
    const firstBodyFocusable = focusables.find((el) => this.bodyEl.contains(el));
    (firstBodyFocusable || focusables[0] || dialog).focus();
  }

  _handleKeyDown(event) {
    if (!this.backdropEl) return;

    if (event.key === 'Escape') {
      if (!this.locked) {
        event.preventDefault();
        this.close();
      }
      return;
    }

    if (event.key === 'Tab') {
      const dialog = this.backdropEl.querySelector('.modal-dialog');
      const focusables = [...dialog.querySelectorAll(FOCUSABLE_SELECTOR)].filter(
        (el) => el.offsetParent !== null
      );
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  _handleBackdropClick(event) {
    if (this.locked) return;
    if (event.target === this.backdropEl || event.target.closest('[data-action="close-modal"]')) {
      this.close();
    }
  }

  close() {
    const cb = this.onClose;
    this.destroy();
    if (typeof cb === 'function') cb();
  }

  destroy() {
    document.removeEventListener('keydown', this._onKeyDown);
    if (this.childComponent && typeof this.childComponent.destroy === 'function') {
      this.childComponent.destroy();
      this.childComponent = null;
    }
    if (this.backdropEl) {
      this.backdropEl.removeEventListener('click', this._onBackdropClick);
      this.backdropEl.remove();
      this.backdropEl = null;
    }
    if (this._previousFocus && this._previousFocus.isConnected) {
      this._previousFocus.focus();
    }
    this._previousFocus = null;
  }
}