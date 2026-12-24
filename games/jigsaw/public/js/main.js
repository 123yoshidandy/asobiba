/**
 * ジグソーパズルの起動
 */

import UI from './ui.js';
import { setupOnline } from './online.js';
import { normalizeSeed, normalizeCount, normalizePicture, trayPieces } from './game.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は gesturestart を止める）
preventZoom();

const ui = new UI();
ui.showTitle();

// オンライン（同じ絵で競う）。入口とロビーは共通の NetplayLobby。招待URL・前回の部屋があれば入る
//   __app.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

// 確かめるときに、ページの外から状態を見られるようにする（debugFill は、残り leave 枚のところまで、順にはめる）
window.__app = ui;
ui.debugFill = (leave = 0) => {
    const pieces = trayPieces(ui.game);
    pieces.slice(0, Math.max(0, pieces.length - leave)).forEach(piece => {
        ui.game.rot[piece] = 0; // 回転ありでも、正しい向きにしてからはめる
        ui.play({ type: 'place', piece }, { quiet: true });
    });
    return ui.game.remaining;
};

// ?play&count=96&seed=3&picture=2 で、その問題がすぐ始まる（確かめる用）
const params = new URLSearchParams(location.search);
if (params.has('play')) {
    ui.startFree({
        seed: normalizeSeed(params.get('seed')) ?? undefined,
        count: params.has('count') ? normalizeCount(params.get('count')) : undefined,
        picture: params.has('picture') ? normalizePicture(params.get('picture')) : undefined
    });
}

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
