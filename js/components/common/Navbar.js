import { escapeHtml } from '../../utils/format.js';

const NAV_ITEMS = [
  { key: 'dashboard', href: '#dashboard', label: 'Resumen' },
  { key: 'vehicles', href: '#vehicles', label: 'Vehículos' },
  { key: 'services', href: '#services', label: 'Servicios' },
  { key: 'parts', href: '#parts', label: 'Repuestos' },
  { key: 'fuel', href: '#fuel', label: 'Combustible' },
  { key: 'history', href: '#history', label: 'Historial' },
  { key: 'settings', href: '#settings', label: 'Ajustes' }
];

export class Navbar {
  constructor(container) {
    this.container = container;
    this.activeKey = 'dashboard';
    this.menuOpen = false;
    this._onClick = this._handleClick.bind(this);
    this._onKeyDown = this._handleKeyDown.bind(this);
  }

  mount() {
    this.render();
    this.container.addEventListener('click', this._onClick);
    document.addEventListener('keydown', this._onKeyDown);
  }

  setActive(navKey) {
    this.activeKey = navKey;
    this.menuOpen = false;
    this.render();
  }

  render() {
    const linksHtml = NAV_ITEMS.map((item) => {
      const isActive = item.key === this.activeKey;
      return `
        <li>
          <a
            href="${item.href}"
            class="nav-link ${isActive ? 'is-active' : ''}"
            ${isActive ? 'aria-current="page"' : ''}
          >
            ${escapeHtml(item.label)}
          </a>
        </li>
      `;
    }).join('');

    this.container.innerHTML = `
      <nav class="navbar-inner" aria-label="Navegación principal">
        <a href="#dashboard" class="navbar-brand" aria-label="AutoControl, ir al Resumen">
          <span class="navbar-brand-mark" aria-hidden="true">AC</span>
          <span>AutoControl</span>
        </a>

        <button
          type="button"
          class="navbar-toggle"
          data-action="toggle-menu"
          aria-expanded="${this.menuOpen ? 'true' : 'false'}"
          aria-controls="main-nav-links"
          aria-label="${this.menuOpen ? 'Cerrar menú' : 'Abrir menú'}"
        >
          <span aria-hidden="true">${this.menuOpen ? '✕' : '☰'}</span>
          <span>Menú</span>
        </button>

        <ul id="main-nav-links" class="navbar-links ${this.menuOpen ? 'is-open' : ''}">
          ${linksHtml}
        </ul>
      </nav>
    `;
  }

  _handleClick(event) {
    const toggleBtn = event.target.closest('[data-action="toggle-menu"]');
    if (toggleBtn) {
      this.menuOpen = !this.menuOpen;
      this.render();
      return;
    }

    if (event.target.closest('.nav-link, .navbar-brand') && this.menuOpen) {
      this.menuOpen = false;
      this.render();
    }
  }

  _handleKeyDown(event) {
    if (event.key === 'Escape' && this.menuOpen) {
      this.menuOpen = false;
      this.render();
      this.container.querySelector('[data-action="toggle-menu"]')?.focus();
    }
  }

  destroy() {
    this.container.removeEventListener('click', this._onClick);
    document.removeEventListener('keydown', this._onKeyDown);
    this.container.innerHTML = '';
  }
}