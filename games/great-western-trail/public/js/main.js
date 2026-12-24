/**
 * グレート・ウエスタン・トレイルの起動
 */

import UI from './ui.js';
import { startFirstSteps } from './first-steps.js';
import firstSteps from './first-steps-data.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は2本指の操作を止める）
// touchmove は止めない（passive でない touchmove があると、スクロールの始まりが遅れるため）
preventZoom();
document.addEventListener('contextmenu', event => {
    if (!event.target.closest('input, textarea')) event.preventDefault();
});

const ui = new UI();
ui.showTitle();
// 招待URL（?room=）か、前回入っていた部屋があれば、オンライン対戦に入る
ui.online.boot();
// 確かめるときに、ページの外から状態を見られるようにする
window.__app = ui;
// はじめての1局だけ、押す所を案内する
startFirstSteps(firstSteps, () => ui.controller);

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
