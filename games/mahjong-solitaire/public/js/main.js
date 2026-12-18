/**
 * 麻雀ソリティアの起動
 */

import UI from './ui.js';
import { setupOnline } from './online.js';
import { solve } from './solver.js';
import { normalizeSeed, normalizeLayout, normalizeShuffles } from './game.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は gesturestart を止める）
preventZoom();

const ui = new UI();
ui.showTitle();

// オンライン（同じ配牌で競う）。入口とロビーは共通の NetplayLobby。招待URL・前回の部屋があれば入る
//   __app.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

// 確かめるときに、ページの外から状態を見られるようにする（debugSolve は、ソルバーの手順で残り leave 組のところまで進める）
window.__app = ui;
ui.debugSolve = (leave = 0) => {
    const { commands } = solve(ui.game, { maxNodes: 400000 });
    commands.slice(0, commands.length - leave).forEach(command => ui.play(command, { quiet: true }));
    return commands.length;
};

// ?play&layout=small&seed=3&shuffles=1 で、その問題がすぐ始まる（確かめる用）
const params = new URLSearchParams(location.search);
if (params.has('play')) {
    ui.startFree({
        seed: normalizeSeed(params.get('seed')) ?? undefined,
        layout: normalizeLayout(params.get('layout')),
        shuffles: params.has('shuffles') ? normalizeShuffles(Number(params.get('shuffles'))) : undefined
    });
}

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
