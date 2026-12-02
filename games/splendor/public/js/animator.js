/**
 * 何が起きたかを動きで見せる
 * 描く前に目印の要素の位置を測り（captureAnchors）、描いたあとで、出来事ごとに複製を元の位置から行き先へ飛ばす（playEvents）
 * 動きを減らす設定のときは動かさない
 */

import { CARDS, TOKEN_COLORS } from './game.js';
import { tokenChip, cardHtml, cardBackHtml, nobleHtml } from './art.js';
import * as Motion from './motion/motion.js';

const DURATION_MS = 560;
const STAGGER_MS = 70;
const CHIP_MAX_PX = 34;
const MAX_EVENTS = 12; // これより多く溜まっていたら（裏のタブから戻ったときなど）、動かさない

const reducedMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）

// 目印の要素の位置（画面の座標）を集める
export function captureAnchors() {
    const rects = {};
    const put = (key, el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) rects[key] = rect;
    };
    document.querySelectorAll('#screen-game [data-bank]').forEach(el => put(`bank:${el.dataset.bank}`, el.querySelector('.chip') ?? el));
    document.querySelectorAll('#screen-game [data-slot]').forEach(el => put(`slot:${el.dataset.slot}`, el));
    document.querySelectorAll('#screen-game [data-deck]').forEach(el => put(`deck:${el.dataset.deck}`, el));
    document.querySelectorAll('#screen-game .card[data-card]').forEach(el => put(`card:${el.dataset.card}`, el));
    document.querySelectorAll('#screen-game .nobles [data-noble]').forEach(el => put(`noble:${el.dataset.noble}`, el));
    document.querySelectorAll('#screen-game [data-player]').forEach(el => put(`player:${el.dataset.player}`, el));
    document.querySelectorAll('#screen-game [data-me-color]').forEach(el => put(`me:${el.dataset.meColor}`, el.querySelector('.chip') ?? el));
    document.querySelectorAll('#screen-game .me-reserved').forEach(el => put('me:reserved', el));
    return rects;
}

// 宝石は、元と行き先が行のような大きな領域でも、宝石1個の大きさの正方形で飛ばす
function chipRect(rect) {
    const size = Math.min(rect.width, rect.height, CHIP_MAX_PX);
    return { left: rect.left + (rect.width - size) / 2, top: rect.top + (rect.height - size) / 2, width: size, height: size };
}

function fly(html, from, to, { delay = 0, cls = '' } = {}) {
    if (!from || !to) return;
    if (cls === 'flyer-chip') {
        from = chipRect(from);
        to = chipRect(to);
    }
    const el = document.createElement('div');
    el.className = `flyer ${cls}`;
    el.innerHTML = html;
    Object.assign(el.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
    document.body.appendChild(el);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const scale = Math.max(0.35, Math.min(1, to.width / from.width, to.height / from.height));
    // 遠いほど高い弧を描く
    const lift = -Math.min(90, 16 + Math.hypot(dx, dy) * 0.18);
    const length = Motion.ms(DURATION_MS);
    const wait = Motion.ms(delay);
    const animation = el.animate([
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        { transform: `translate(${dx / 2}px, ${dy / 2 + lift}px) scale(${(1 + scale) / 2})`, opacity: 1, offset: 0.5 },
        { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0.9 }
    ], { duration: length, delay: wait, easing: 'cubic-bezier(.45,.05,.4,1)', fill: 'backwards' });
    Motion.track(animation, length + wait);
    const remove = () => el.remove();
    animation.finished.then(remove, remove);
    // 裏のタブなどで終わりが来なくても、必ず消す
    setTimeout(remove, length + wait + 400);
}

function pulse(selector) {
    const el = document.querySelector(selector);
    const length = Motion.ms(420);
    const wait = Motion.ms(260);
    const animation = el?.animate([{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1.04)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }],
        { duration: length, delay: wait, easing: 'ease-out', fill: 'backwards' });
    if (animation) Motion.track(animation, length + wait);
}

// 出来事を順に動かす。before：描く前の位置、you：画面の持ち主の席
// 動きの合計の長さ（普通の速さでのミリ秒）を返す。CPU の手を待たせるのに使う
export function playEvents(events, before, { you }) {
    if (events.length === 0 || events.length > MAX_EVENTS || reducedMotion()) return 0;
    const after = captureAnchors();
    // 持ち主の宝石は色ごとの欄へ、ほかの人は行へ
    const gemSpot = (rects, seat, color) => (seat === you ? rects[`me:${color}`] : null) ?? rects[`player:${seat}`];
    let delay = 0;
    let end = 0;
    const chips = (tokens, from, to, step = STAGGER_MS) => {
        TOKEN_COLORS.forEach(color => {
            for (let i = 0; i < (tokens?.[color] ?? 0); i++) {
                fly(tokenChip(color), from(color), to(color), { delay, cls: 'flyer-chip' });
                end = Math.max(end, delay + DURATION_MS);
                delay += step;
            }
        });
    };

    events.forEach(event => {
        const seat = event.seat;
        switch (event.type) {
        case 'take':
            chips(event.tokens, c => before[`bank:${c}`], c => gemSpot(after, seat, c));
            break;
        case 'discard':
            chips(event.tokens, c => gemSpot(before, seat, c), c => after[`bank:${c}`]);
            break;
        case 'buy': {
            const card = CARDS[event.card];
            const from = before[`card:${event.card}`];
            chips(event.payment, c => gemSpot(before, seat, c), c => after[`bank:${c}`], 40);
            fly(cardHtml(event.card), from, gemSpot(after, seat, card.bonus), { delay, cls: 'flyer-card' });
            end = Math.max(end, delay + DURATION_MS);
            delay += 160;
            break;
        }
        case 'reserve': {
            const from = event.from.deck ? before[`deck:${event.from.deck}`] : before[`card:${event.card}`];
            const to = seat === you ? (after[`card:${event.card}`] ?? after['me:reserved']) : after[`player:${seat}`];
            const html = event.card === null || (event.hidden && seat !== you) ? cardBackHtml(event.level) : cardHtml(event.card);
            fly(html, from, to, { delay, cls: 'flyer-card' });
            end = Math.max(end, delay + DURATION_MS);
            if (event.gold) {
                fly(tokenChip('gold'), before['bank:gold'], gemSpot(after, seat, 'gold'), { delay: delay + 120, cls: 'flyer-chip' });
                end = Math.max(end, delay + 120 + DURATION_MS);
            }
            delay += 200;
            break;
        }
        case 'refill':
            pulse(`#screen-game [data-slot="${event.level}-${event.slot}"] .card`);
            end = Math.max(end, 260 + 420);
            break;
        case 'noble':
            fly(nobleHtml(event.noble), before[`noble:${event.noble}`], after[`player:${seat}`], { delay, cls: 'flyer-noble' });
            end = Math.max(end, delay + DURATION_MS);
            delay += 200;
            break;
        default:
            break;
        }
    });
    return end;
}
