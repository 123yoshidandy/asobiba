import UI from './ui.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { renderHelpPictures } from './help-pictures.js';

preventZoom();
const ui = new UI();
ui.showTitle();
// 招待URL（?room=）か、前回入っていた部屋があれば、オンライン対戦に入る
ui.online.boot();
// ページの外から状態を見られるようにする
window.__app = ui;
registerServiceWorker();

// 遊び方の図
renderHelpPictures(document.getElementById('help'));
