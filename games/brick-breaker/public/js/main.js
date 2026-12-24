/**
 * ブロック崩しの起動
 */

import UI from './ui.js';
import { setupOnline } from './online.js';
import { setupVersus } from './versus-ui.js';
import { applyCommand, replay, step } from './game.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は gesturestart を止める）
preventZoom();

const ui = new UI();
ui.showTitle();

// オンライン（同じシードで得点を競う）。入口とロビーは共通の NetplayLobby。招待URL・前回の部屋があれば入る
//   __app.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

// 2人で打ち合う遊び（1台。相手は CPU も選べる）
ui.versus = setupVersus(ui);

// 確かめるときに、ページの外から状態を見られるようにする
// debugStep(n)：n フレーム進める。debugCommand(cmd)：操作を 1 つ入れる。debugReplay()：今の記録から作り直した結果
window.__app = ui;
ui.debugStep = (n = 1) => { for (let i = 0; i < n; i++) step(ui.game); };
ui.debugCommand = (command) => applyCommand(ui.game, command);
ui.debugReplay = () => replay(ui.game.seed, ui.game.difficulty, ui.game.log, { stage: ui.game.startStage, maxFrames: ui.game.frame });

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
