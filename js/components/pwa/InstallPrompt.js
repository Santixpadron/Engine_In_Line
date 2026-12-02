export class InstallPrompt {
  constructor(container, { pwaController } = {}) {
    this.container = container;
    this.pwaController = pwaController;
    this._onUpdate = this.render.bind(this);
    this._onClick = this._handleClick.bind(this);
  }

  mount() {
    this.render();
    this.container.addEventListener('click', this._onClick);
    window.addEventListener('vm:pwa-change', this._onUpdate);
  }

  _isStandalone() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
    );
  }

  _isIos() {
    return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  }

  render() {
    const canInstall = Boolean(this.pwaController?.hasInstallPrompt());
    const swStatus = this.pwaController?.getSwStatus() || 'No registrado';

    let bodyHtml = '';
    if (this._isStandalone()) {
      bodyHtml = `<p class="text-muted">La aplicación ya está instalada y ejecutándose en modo independiente.</p>`;
    } else if (canInstall) {
      bodyHtml = `
        <p class="text-muted">Instala AutoControl en tu dispositivo para abrirlo como aplicación y usarlo sin conexión.</p>
        <div>
          <button type="button" class="btn btn-primary" data-action="install-pwa">
            Instalar aplicación
          </button>
        </div>
      `;
    } else if (this._isIos()) {
      bodyHtml = `
        <p class="text-muted">
          En Safari para iOS: pulsa el botón <strong>Compartir</strong> y elige <strong>«Agregar a pantalla de inicio»</strong>.
        </p>
      `;
    } else {
      bodyHtml = `
        <p class="text-muted">
          Si tu navegador lo soporta (HTTPS o localhost), verás el icono de instalación en la barra de direcciones cuando la PWA esté lista.
        </p>
      `;
    }

    this.container.innerHTML = `
      <div class="install-box">
        <div class="record-badges">
          <span class="badge badge-info">Service Worker: ${swStatus}</span>
          ${this.pwaController?.hasUpdateReady() ? '<span class="badge badge-warning">Actualización disponible</span>' : ''}
        </div>
        ${bodyHtml}
        ${this.pwaController?.hasUpdateReady() ? `
          <div>
            <button type="button" class="btn btn-secondary btn-sm" data-action="apply-update">
              Aplicar actualización ahora
            </button>
          </div>
        ` : ''}
      </div>
    `;
  }

  async _handleClick(event) {
    if (event.target.closest('[data-action="install-pwa"]')) {
      await this.pwaController?.promptInstall();
      this.render();
    } else if (event.target.closest('[data-action="apply-update"]')) {
      this.pwaController?.applyUpdate();
    }
  }

  destroy() {
    this.container.removeEventListener('click', this._onClick);
    window.removeEventListener('vm:pwa-change', this._onUpdate);
    this.container.innerHTML = '';
  }
}