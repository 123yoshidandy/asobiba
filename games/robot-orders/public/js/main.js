/**
 * 指令ロボレースの起動
 */

import UI from './ui.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

preventZoom();
document.addEventListener('contextmenu', event => {
    if (!event.target.closest('input, textarea')) event.preventDefault();
});

const ui = new UI();
ui.showTitle();
window.__app = ui;
ui.online.boot(); // 招待の URL（?room=）から入る、または前の部屋に戻る

registerServiceWorker();
