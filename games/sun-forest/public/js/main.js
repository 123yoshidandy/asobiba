/**
 * フォトシンセシスの起動
 */
import UI from './ui.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { renderHelpPictures } from './help-pictures.js';

preventZoom();

const ui = new UI();
ui.showTitle();
// 確かめるときに、ページの外から状態を見られるようにする
window.__app = ui;
ui.online.boot(); // 招待の URL（?room=）から入る、または前の部屋に戻る

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();

// 遊び方の図
renderHelpPictures(document.getElementById('help'));
