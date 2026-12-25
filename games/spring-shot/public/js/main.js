/**
 * ばねだまの起動
 */

import UI from './ui.js';
import withRace from './race-ui.js';
import { setupOnline } from './online.js';
import { applyCommand, step } from './game.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

preventZoom();

const ui = new (withRace(UI))();
ui.showTitle();

// 確かめるときに、ページの外から状態を見られるようにする
// debugStep(n)：n 刻み進める。debugCommand(cmd)：操作を 1 つ入れる
window.__app = ui;

// ui.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);
ui.debugStep = (n = 1) => { for (let i = 0; i < n; i++) step(ui.state, (e) => ui.onEvent(e)); ui.render(); ui.updateHud(); };
ui.debugCommand = (command) => { const ok = applyCommand(ui.state, command); ui.startLoop(); return ok; };

registerServiceWorker();
