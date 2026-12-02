/**
 * 何が起きたかを動きで見せる
 * 描く前に目印の要素の位置を測り（captureAnchors）、描いたあとで、出したカードの複製を元の位置から石へ飛ばす（playEvents）
 * 取った石は CSS（.stone.just）で光らせる。動きを減らす設定のときは動かさない（Motion が見る）
 */

import * as Motion from './motion/motion.js';
import { chipHtml } from './art.js';

const MAX_EVENTS = 6; // これより多く溜まっていたら（裏のタブから戻ったときなど）、動かさない

export function captureAnchors() {
    return {
        hand: [...document.querySelectorAll('#hand .card')].map(el => ({ card: el.dataset.card, rect: Motion.rectOf(el) })),
        rival: Motion.rectOf(document.querySelector('#rival-hand'))
    };
}

export function playEvents(events, before, { you }) {
    if (events.length === 0 || events.length > MAX_EVENTS) return;
    events.forEach(event => {
        if (event.type !== 'play') return;
        const who = event.seat === you ? 'me' : 'op';
        const chips = document.querySelectorAll(`[data-stone-side="${event.stone}"][data-side="${who}"] .chip`);
        const to = chips[chips.length - 1];
        if (!to) return;
        const from = event.seat === you ? before.hand.find(h => h.card === String(event.card))?.rect : before.rival;
        // 行き先の札は、飛んでいる間は隠しておく（着いたら現れる）
        Motion.fly(from, to, { content: chipHtml(event.entry), hide: to, className: 'flyer' });
    });
}
