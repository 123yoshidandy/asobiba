/**
 * ビデオポーカーの起動
 */

import UI from './ui.js';
import { setupOnline } from './online.js';
import { bestHolds } from './hint.js';
import { MAX_BET } from './game.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

// 画面を拡大させない（ふつうは style.css の touch-action で止まる。古い iOS は gesturestart を止める）
preventZoom();

const ui = new UI();
ui.showTitle();

// オンライン（同じ配札で競う）。入口とロビーは共通の NetplayLobby。招待URL・前回の部屋があれば入る
//   __app.online：NetplayLobby（mode・controller。scripts/online-e2e.mjs が使う）
ui.online = setupOnline(ui);

// 確かめるときに、ページの外から状態を見られるようにする（debugPlay は、ヒントの残し方で n ハンドを進める）
window.__app = ui;
ui.debugPlay = (hands = 1, bet = MAX_BET) => {
    const game = ui.game;
    for (let i = 0; i < hands && game.phase !== 'over'; i++) {
        if (game.phase === 'ready') ui.play({ type: 'deal', bet });
        if (game.phase === 'hold') ui.play({ type: 'draw', holds: bestHolds(game).holds });
        if (game.phase === 'win') ui.play({ type: 'collect' });
    }
    ui.render({ instant: true });
    if (game.phase === 'over') ui.finish();
};

// ホーム画面に置いて、オフラインでも開けるようにする（PWA）
registerServiceWorker();
