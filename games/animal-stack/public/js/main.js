/**
 * どうぶつ積みの起動
 */

import UI from './ui.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

preventZoom();

const ui = new UI();
ui.showTitle();

// 確かめるときに、ページの外から状態を見られるようにする
window.__app = ui;

registerServiceWorker();
