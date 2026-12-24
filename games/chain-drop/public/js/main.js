/**
 * れんさ玉の起動
 */

import UI from './ui.js';
import { applyCommand, replay } from './game.js';
import { advance } from './driver.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { setupOnline } from './online.js';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は gesturestart を止める）
preventZoom();

const ui = new UI();
ui.showTitle();

// 確かめるときに、ページの外から状態を見られるようにする
// debugStep(n)：n フレーム進める。debugCommand(cmd)：操作を 1 つ入れる。debugReplay()：今の記録から作り直した結果
window.__app = ui;
ui.debugStep = (n = 1) => { for (let i = 0; i < n; i++) advance(ui.match, ui.brains, (e) => ui.onEvent(e)); };
ui.debugCommand = (command) => applyCommand(ui.match, command);
ui.debugReplay = () => replay(ui.match.seed, ui.match.mode, ui.match.cpu, ui.match.log, { frames: ui.match.frame });

// ui.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
