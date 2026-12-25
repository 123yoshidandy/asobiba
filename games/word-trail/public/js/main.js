/**
 * ことばなぞりの起動
 */

import UI from './ui.js';
import { setupOnline } from './online.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

preventZoom();
document.addEventListener('contextmenu', event => {
    if (!event.target.closest('input, textarea')) event.preventDefault();
});

const ui = new UI();
ui.showTitle();
window.__app = ui;
ui.online = setupOnline(ui); // __app.online：NetplayLobby
registerServiceWorker();
