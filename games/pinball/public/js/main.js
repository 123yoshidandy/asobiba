/**
 * ピンボールの起動
 */

import UI from './ui.js';
import { setupOnline } from './online.js';
import { applyCommand, replay, tick } from './game.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は gesturestart を止める）
preventZoom();

const ui = new UI();
ui.showTitle();

// オンライン（同じシードで得点を競う）。入口とロビーは共通の NetplayLobby。招待URL・前回の部屋があれば入る
//   __app.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

// 確かめるときに、ページの外から状態を見られるようにする
// debugTick(n)：n 刻み進める。debugPlunger(ticks)：スプリングを ticks 刻み引いて離す。debugReplay()：今の記録から作り直した結果
window.__app = ui;
ui.debugTick = (n = 1) => { for (let i = 0; i < n; i++) tick(ui.game); };
ui.debugPlunger = (ticks = 100) => {
    applyCommand(ui.game, { type: 'plunger', down: true });
    ui.debugTick(ticks);
    applyCommand(ui.game, { type: 'plunger', down: false });
};
ui.debugReplay = () => replay(ui.game.seed, ui.game.log, { maxTicks: ui.game.tick });

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
