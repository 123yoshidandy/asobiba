/**
 * マインスイーパーの起動
 */

import UI from './ui.js';
import { setupOnline } from './online.js';
import { suggest } from './hint.js';
import { applyCommand } from './game.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は gesturestart を止める）
preventZoom();

const ui = new UI();
ui.showTitle();

// オンライン（同じ盤を、先に開け切るのを競う）。入口とロビーは共通の NetplayLobby。招待URL・前回の部屋があれば入る
//   __app.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

// 確かめるときに、ページの外から状態を見られるようにする
// debugSolve(max)：ヒントがすすめる安全なマスを、決まらなくなるまで開ける（max 手まで）。打った手数を返す
window.__app = ui;
ui.debugSolve = (max = Infinity) => {
    let steps = 0;
    while (steps < max && ui.game && ui.game.status === 'playing') {
        const hint = suggest(ui.game);
        if (hint.kind !== 'safe') break;
        ui.play({ type: 'open', i: hint.cell }, { quiet: true });
        steps++;
    }
    return steps;
};
ui.debugApply = (command) => applyCommand(ui.game, command);

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
