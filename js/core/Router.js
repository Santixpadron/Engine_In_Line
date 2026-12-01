import { setPreference } from '../storage/preferences.js';

export class Router {
  constructor(outlet, { onNotFound, onRouteChange } = {}) {
    this.outlet = outlet;
    this.onNotFound = onNotFound;
    this.onRouteChange = onRouteChange;
    this.routes = [];
    this.currentView = null;
    this.historyStack = [];
    this._onHashChange = this._handleRoute.bind(this);
  }

  register(pattern, { title, factory, navKey }) {
    const paramNames = [];
    const regexStr = pattern.replace(/:([a-zA-Z0-9_]+)/g, (_, name) => {
      paramNames.push(name);
      return '([^/]+)';
    });
    this.routes.push({
      pattern,
      regex: new RegExp(`^${regexStr}$`),
      paramNames,
      title,
      factory,
      navKey
    });
    return this;
  }

  start() {
    window.addEventListener('hashchange', this._onHashChange);
    if (!window.location.hash) {
      window.location.hash = '#dashboard';
    } else {
      this._handleRoute();
    }
  }

  navigate(hash) {
    const target = hash.startsWith('#') ? hash : `#${hash}`;
    if (window.location.hash === target) {
      this._handleRoute();
    } else {
      window.location.hash = target;
    }
  }

  back(fallbackHash = '#dashboard') {
    if (this.historyStack.length > 1) {
      this.historyStack.pop();
      const prev = this.historyStack.pop();
      this.navigate(prev || fallbackHash);
    } else {
      this.navigate(fallbackHash);
    }
  }

  _match(hash) {
    const clean = (hash || '#dashboard').split('?')[0];
    for (const route of this.routes) {
      const match = clean.match(route.regex);
      if (match) {
        const params = {};
        route.paramNames.forEach((name, idx) => {
          params[name] = decodeURIComponent(match[idx + 1]);
        });
        return { route, params, hash: clean };
      }
    }
    return null;
  }

  async _handleRoute() {
    const rawHash = window.location.hash || '#dashboard';
    const matched = this._match(rawHash);

    if (this.currentView && typeof this.currentView.destroy === 'function') {
      this.currentView.destroy();
      this.currentView = null;
    }

    this.outlet.innerHTML = '';
    window.scrollTo({ top: 0, behavior: 'instant' });

    if (!matched) {
      document.title = 'AutoControl — Ruta no encontrada';
      if (this.onRouteChange) this.onRouteChange(null, rawHash);
      if (this.onNotFound) {
        this.currentView = this.onNotFound(this.outlet, rawHash);
      }
      return;
    }

    const { route, params, hash } = matched;
    if (this.historyStack[this.historyStack.length - 1] !== hash) {
      this.historyStack.push(hash);
      if (this.historyStack.length > 30) this.historyStack.shift();
    }

    setPreference('lastRoute', hash);
    document.title = `AutoControl — ${route.title}`;
    if (this.onRouteChange) this.onRouteChange(route.navKey, hash);

    this.currentView = route.factory(this.outlet, params, this);
    if (this.currentView && typeof this.currentView.mount === 'function') {
      await this.currentView.mount();
    }
  }

  destroy() {
    window.removeEventListener('hashchange', this._onHashChange);
    if (this.currentView && typeof this.currentView.destroy === 'function') {
      this.currentView.destroy();
    }
  }
}