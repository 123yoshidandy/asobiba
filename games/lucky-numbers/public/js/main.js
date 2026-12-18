/**
 * Lucky Numbers の起動
 */

import UI from './ui.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は2本指の操作を止める）
// touchmove は止めない（passive でない touchmove があると、スクロールの始まりが遅れるため）
preventZoom();

document.addEventListener('DOMContentLoaded', async () => {
    const ui = new UI();
    window.__app = ui; // ヘッドレス Chrome での確認用（状態を見る口）

    // 開始画面を出してから、招待のURL（?room=部屋番号）か前回入っていた部屋があれば、その部屋に入る（共通の NetplayLobby）
    ui.showSetup();
    await ui.online.boot();
});

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
