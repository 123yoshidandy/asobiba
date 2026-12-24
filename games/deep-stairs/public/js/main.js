/**
 * 奈落の石段の起動
 */

import UI from './ui.js';
import { replay } from './game.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { setupOnline } from './online.js';

preventZoom();

const ui = new UI();
ui.showTitle();

// 確かめるときに、ページの外から状態を見られるようにする
// debugReplay()：今の記録から作り直した結果
window.__app = ui;
ui.debugReplay = () => replay(ui.state.seed, ui.state.commands);

// ui.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

registerServiceWorker();
