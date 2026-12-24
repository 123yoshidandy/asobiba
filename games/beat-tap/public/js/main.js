/**
 * タップビートの起動
 */

import UI from './ui.js';
import { replay } from './game.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は gesturestart を止める）
preventZoom();

const ui = new UI();
ui.showTitle();

// 確かめるときに、ページの外から状態を見られるようにする
// debugReplay()：今の記録から作り直した結果
window.__app = ui;
ui.debugReplay = () => replay(ui.state.chart, ui.state.log);

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
