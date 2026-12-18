/**
 * 2048 スライドの起動
 */

import UI from './ui.js';
import { setupOnline } from './online.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は gesturestart を止める）
preventZoom();

const ui = new UI();
ui.showTitle();

// オンライン（同じ盤で得点を競う）。入口とロビーは共通の NetplayLobby。招待URL・前回の部屋があれば入る
//   __app.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

// 確かめるときに、ページの外から状態を見られるようにする
//   __app.game：いまのゲーム（盤・得点・操作の列など）
//   __app.debugMove(dir)：向きを指定して動かす（'up'・'right'・'down'・'left'）
//   __app.debugSet(board, score)：盤の並びを差し替える（結果の画面などを確かめる用。記録には数えない）
window.__app = ui;

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
