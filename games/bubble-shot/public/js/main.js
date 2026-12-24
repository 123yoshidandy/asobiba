/**
 * 色玉うちの起動
 */

import UI from './ui.js';
import { setupOnline } from './online.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

preventZoom();

const ui = new UI();
ui.showTitle();

// 確かめるときに、ページの外から状態を見られるようにする
window.__app = ui;

// __app.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

registerServiceWorker();
