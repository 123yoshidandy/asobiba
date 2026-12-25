/**
 * 起動
 */

import UI from './ui.js';
import withRace from './race-ui.js';
import { setupOnline } from './online.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { renderHelpPictures } from './help-pictures.js';

preventZoom();

renderHelpPictures(document.getElementById('help'));
const ui = new (withRace(UI))();
ui.showTitle();

// 確かめるときに、ページの外から状態を見られるようにする
window.__app = ui;

// ui.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

registerServiceWorker();
