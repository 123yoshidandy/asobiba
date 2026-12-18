/**
 * ジュエルパズルの起動
 */

import UI from './ui.js';
import { setupOnline } from './online.js';
import { applyCommand, replay } from './game.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は gesturestart を止める）
preventZoom();

const ui = new UI();
ui.showTitle();

// オンライン（同じ盤で競う）。入口とロビーは共通の NetplayLobby。招待URL・前回の部屋があれば入る
//   __app.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

// 確かめるときに、ページの外から状態を見られるようにする
// debugMove(x1, y1, x2, y2)：入れ替えを 1 手指す。debugReplay()：今の記録から作り直した結果
window.__app = ui;
ui.debugMove = (x1, y1, x2, y2) => ui.move(x1, y1, x2, y2);
ui.debugCommand = (command) => applyCommand(ui.game, command);
ui.debugReplay = () => replay(ui.game.seed, ui.game.mode, ui.game.stage, ui.game.log);

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
