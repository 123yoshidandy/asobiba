/**
 * Lucky Numbers の起動
 */

import UI from './ui.js';
import NetplayClient from './netplay/netplay-client.mjs';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は2本指の操作を止める）
// touchmove は止めない（passive でない touchmove があると、スクロールの始まりが遅れるため）
preventZoom();

document.addEventListener('DOMContentLoaded', async () => {
    const ui = new UI();
    window.__app = ui; // ヘッドレス Chrome での確認用（状態を見る口）

    // 招待のURL（?room=部屋番号）で開いたら、その部屋に参加する
    if (NetplayClient.inviteRoomCode()) {
        await ui.openInvite();
        return;
    }
    // 前回入っていた部屋があれば戻る。なければ開始画面
    ui.showSetup();
    await ui.resumeOnline();
});

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
