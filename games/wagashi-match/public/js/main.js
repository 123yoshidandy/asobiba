/**
 * 和菓子ならべの起動
 */

import UI from './ui.js';
import { setupOnline } from './online.js';
import { normalizeSeed, normalizeMode } from './game.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は gesturestart を止める）
preventZoom();

const ui = new UI();
ui.showTitle();

// オンライン（同じ盤で競う）。入口とロビーは共通の NetplayLobby。招待URL・前回の部屋があれば入る
//   __app.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

// 確かめるときに、ページの外から状態を見られるようにする
window.__app = ui;

// ?play&mode=time&seed=3 で、その問題がすぐ始まる（確かめる用）
const params = new URLSearchParams(location.search);
if (params.has('play')) {
    ui.startFree({
        seed: normalizeSeed(params.get('seed')) ?? undefined,
        mode: params.has('mode') ? normalizeMode(params.get('mode')) : undefined
    });
}

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
