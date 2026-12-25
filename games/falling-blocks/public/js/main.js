/**
 * 落ちものブロックの起動
 */

import UI from './ui.js';
import { setupOnline } from './online.js';
import { applyCommand, replay, step } from './game.js';
import { stepVersus } from './versus.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は gesturestart を止める）
preventZoom();

const ui = new UI();
ui.showTitle();

// オンライン（同じシードで得点を競う）。入口とロビーは共通の NetplayLobby。招待URL・前回の部屋があれば入る
//   __app.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

// 確かめるときに、ページの外から状態を見られるようにする
// debugStep(n)：n フレーム進める。debugCommand(cmd)：操作を 1 つ入れる。debugReplay()：今の記録から作り直した結果
window.__app = ui;
ui.debugStep = (n = 1) => { for (let i = 0; i < n; i++) if (ui.match) stepVersus(ui.match); else step(ui.game); };
ui.debugCommand = (command) => (ui.match ? ui.send(0, command) : applyCommand(ui.game, command));
ui.debugReplay = () => replay(ui.game.seed, ui.game.mode, ui.game.log, { maxFrames: ui.game.frame, penta: ui.game.penta, invisible: ui.game.invisible });

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
