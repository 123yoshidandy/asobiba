/**
 * 何が起きたかを動きで見せる
 * 描く前に、カード（data-card）と目印の要素の位置を測り（captureAnchors）、描いたあとで複製を元の位置から行き先へ飛ばす（playEvents）
 * 動きを減らす設定のときは動かさない
 */

import * as Motion from './motion/motion.js';
import { cardHtml, cardBackHtml } from './art.js';

const DURATION_MS = 480;
const MAX_EVENTS = 6; // これより多く溜まっていたら（裏のタブから戻ったときなど）、動かさない

const reducedMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）
const rectOf = (el) => {
    const rect = el?.getBoundingClientRect();
    return rect && rect.width > 0 && rect.height > 0 ? rect : null;
};

export function captureAnchors() {
    const cards = {};
    document.querySelectorAll('#screen-game [data-card]').forEach(el => { cards[el.dataset.card] = rectOf(el); });
    return { cards, rival: rectOf(document.querySelector('#rival-hand')), deck: rectOf(document.querySelector('#deck')) };
}

function fly(html, from, to, { delay = 0, hide = null, size = null } = {}) {
    // 部品の fly（複製を飛ばす）で、終わるまで数えてもらう。見た目は .flyer の CSS のまま
    Motion.fly(from, to, { content: html, delay, duration: DURATION_MS, hide, size, className: 'flyer' });
}

export function playEvents(events, before, { you }) {
    if (events.length === 0 || events.length > MAX_EVENTS || reducedMotion()) return;
    const after = captureAnchors();
    const cardSize = Object.values(before.cards).find(r => r && r.width > 30) ?? null;
    let delay = 0;
    events.forEach(event => {
        const mine = event.seat === you;
        if (event.type === 'play') {
            const from = mine ? before.cards[event.card] : before.rival;
            const target = document.querySelector(`#screen-game [data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { delay, hide: target, size: mine ? null : cardSize });
        } else if (event.type === 'draw') {
            const from = event.from === 'deck' ? before.deck : before.cards[event.card];
            const target = mine ? document.querySelector(`#hand [data-card="${event.card}"]`) : null;
            const to = mine ? rectOf(target) : after.rival;
            const html = event.card === null ? cardBackHtml() : cardHtml(event.card);
            fly(html, from, to, { delay, hide: target, size: cardSize });
        }
        delay += 140;
    });
    // カードの飛ぶ動きが終わるまで、CPU の手を待たせる（fly は部品が数えているので、同じ長さを数える）
    Motion.hold(DURATION_MS + delay);
}
