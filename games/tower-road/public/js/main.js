/**
 * 道の塔まもりの起動
 */

import UI from './ui.js';
import { applyCommand, replay, step } from './game.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { setupOnline } from './online.js';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は gesturestart を止める）
preventZoom();

const ui = new UI();
ui.showTitle();

// 確かめるときに、ページの外から状態を見られるようにする
// debugStep(n)：n 刻み進める。debugCommand(cmd)：操作を 1 つ入れる。debugReplay()：今の記録から作り直した結果
window.__app = ui;
ui.debugStep = (n = 1) => { for (let i = 0; i < n; i++) step(ui.state, (e) => ui.onEvent(e)); ui.refresh(); };
ui.debugCommand = (command) => { const ok = applyCommand(ui.state, command); ui.refresh(); return ok; };
ui.debugReplay = () => replay(ui.state.map, ui.state.level, ui.state.log, { ticks: ui.state.tick });

// ui.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
