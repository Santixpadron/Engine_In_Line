import { escapeHtml } from '../data/utils.js';

export class LoadingState {
 constructor(container, { message = 'Cargando información...' } = {}) {
   this.container = container;
   this.message = message;
 }

 mount() {
   this.container.innerHTML = `
     <div class="state-box" role="status" aria-live="polite">
       <div class="spinner" aria-hidden="true"></div>
       <p>${escapeHtml(this.message)}</p>
     </div>
   `;
 }

 destroy() {
   this.container.innerHTML = '';
 }
}
