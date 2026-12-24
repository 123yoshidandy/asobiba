/**
 * 起動
 */

import UI from './ui.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { renderHelpPictures } from './help-pictures.js';

preventZoom();

renderHelpPictures(document.getElementById('help'));
const ui = new UI();
ui.showTitle();

// 確かめるときに、ページの外から状態を見られるようにする
window.__app = ui;

registerServiceWorker();
