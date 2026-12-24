/**
 * くだもの箱の起動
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
// debugStep(n)：n フレーム進める。debugDrop(x)：x に落とす。debugReplay()：今の記録から作り直した結果
window.__app = ui;
ui.debugStep = (n = 1) => { for (let i = 0; i < n; i++) step(ui.game, (e) => ui.onEvent(e)); ui.render(); };
ui.debugDrop = (x) => applyCommand(ui.game, { type: 'drop', x });
ui.debugReplay = () => replay(ui.game.seed, ui.game.log, { frames: ui.game.frame });

// ui.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
