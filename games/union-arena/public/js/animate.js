/**
 * moves.js が決めた動きを、描き直したあとの場に当てる（部品は motion/motion.js。動きを減らす設定と、隠れた画面では動かさない）
 * 流れは、描き直す前に snapshot()、描き直したあとに animate()。描き直すたびに rehide() をかける（飛ぶ先を隠し、途中の動きを新しい要素へ引き継ぐ）
 */
import * as Motion from './motion/motion.js';

const FLY_MS = 320;
const TURN_MS = 260;
const LUNGE_MS = 360;
const STAGGER_MS = 30;
const MAX_STAGGER = 5;
const FLYER = 'union-flyer';
const BACK = '<span class="card back"></span>';
const BACK_SIZE = { width: 34, height: 47 };

// 飛んでいる札の行き先の uid → 飛ばしている複製。描き直しても行き先は隠しておき、二重に見えないようにする
const flights = new Map();

// 飛んでいる途中の札を、次の動きが来たら着地させる（複製を消して、本物を見せる）
function land(table, uid) {
    if (!flights.has(uid)) return;
    flights.get(uid)?.remove();
    flights.delete(uid);
    const el = cardAt(table, uid);
    if (el) el.style.visibility = '';
}

// 札の HTML から、番号と、飛ぶ間だけ付けた非表示を外す（付いたまま複製すると、複製も見えない）
const bare = (el) => el.outerHTML.replace(/ data-uid="\d+"/, '').replace(/visibility: hidden;?/, '');

const cardAt = (table, uid) => table.querySelector(`[data-uid="${uid}"]`);

export function snapshot(table) {
    const cards = new Map();
    table.querySelectorAll('[data-uid]').forEach((el) => {
        const rect = Motion.rectOf(el);
        if (rect) cards.set(el.dataset.uid, { rect, html: bare(el), parent: el.parentElement.className });
    });
    return cards;
}

// 本物の要素にかけている動き。描き直すと要素が入れ替わるので、続きを新しい要素にかけ直す
const running = new Set();

function keep(selector, animation) {
    if (animation?.effect) running.add({ selector, el: animation.effect.target, animation, copy: false });
}

function resume(table) {
    for (const entry of running) {
        const { effect, currentTime } = entry.animation;
        const over = currentTime === null || currentTime >= effect.getComputedTiming().endTime;
        const el = over ? null : table.querySelector(entry.selector);
        if (!el) running.delete(entry);
        else if (el !== entry.el) {
            const next = el.animate(effect.getKeyframes(), effect.getTiming());
            next.currentTime = currentTime;
            Object.assign(entry, { el, animation: next, copy: true });
        }
    }
}

// 次の動きを始める前に、引き継いだ分は止める（位置は snapshot() が覚えていて、そこから動かし直す）
function settle() {
    for (const { animation, copy } of running) if (copy) animation.cancel();
    running.clear();
}

export function rehide(table) {
    for (const uid of flights.keys()) {
        const el = cardAt(table, uid);
        if (el) el.style.visibility = 'hidden';
    }
    resume(table);
}

// 対局を離れるとき
export function reset() {
    flights.clear();
    running.clear();
    globalThis.document?.querySelectorAll(`.${FLYER}`).forEach((el) => el.remove());
}

// 複製は body の下に置くので、札の見た目が変わらないように、元の列の class で包む
const ghost = (html, parent, height) => `<div class="ghost ${parent}" style="--h:${height}px">${html}</div>`;

// 横に送った手札の外にある行き先は、手札の欄の見えている端にする
function inHand(table, rect) {
    const hand = Motion.rectOf(table.querySelector('.hand'));
    if (!rect || !hand) return rect;
    const { top, width, height } = rect;
    const left = Math.max(hand.left, Math.min(rect.left, hand.left + hand.width - width));
    return { left, top, width, height };
}

// 動かして、かかる時間（ミリ秒）を返す
export function animate(table, before, moves, you) {
    if (!Motion.enabled() || globalThis.document?.hidden || !moves.length) return 0;
    settle();
    let longest = 0;
    let order = 0;
    const me = you ?? 0;
    const took = (ms) => { longest = Math.max(longest, ms); };
    const spot = (seat, selector) => Motion.rectOf(table.querySelector(`.head[data-seat="${seat}"] ${selector}`));
    const flown = new Set();
    for (const move of moves) if (move.uid !== undefined) land(table, String(move.uid));

    const fly = (from, to, content, { uid = null, size = null, delay = 0 } = {}) => {
        if (!from || !to) return;
        if (uid !== null) {
            flights.set(uid, null);
            rehide(table);
        }
        took(FLY_MS + delay);
        const last = globalThis.document?.body.lastElementChild;
        const landed = Motion.fly(from, to, { content, size, delay, duration: FLY_MS, className: FLYER });
        if (uid === null) return;
        // Motion.fly は複製を body の最後に足す
        const added = globalThis.document?.body.lastElementChild;
        const flyer = added && added !== last ? added : null;
        flights.set(uid, flyer);
        landed.then(() => {
            // 途中で着地させたあとに次が飛んでいたら、そちらに任せる
            if (flights.get(uid) !== flyer) return;
            flights.delete(uid);
            const el = cardAt(table, uid);
            if (el) el.style.visibility = '';
        });
    };
    const stagger = () => STAGGER_MS * Math.min(order++, MAX_STAGGER);
    const run = (selector, frames, duration, delay = 0) => {
        const el = table.querySelector(selector);
        if (!el?.animate) return;
        took(duration + delay);
        const animation = el.animate(frames, { duration, delay, easing: 'ease-in-out' });
        keep(selector, animation);
        Motion.track(animation, duration + delay);
    };
    const own = (uid) => `[data-uid="${uid}"]`;

    for (const move of moves) {
        const uid = move.uid === undefined ? null : String(move.uid);
        const old = uid === null ? null : before.get(uid);
        const el = uid === null ? null : cardAt(table, uid);
        const toward = move.seat === me ? -1 : 1;
        switch (move.kind) {
        case 'enter':
        case 'raid': {
            if (!el) break;
            const to = Motion.rectOf(el);
            flown.add(uid);
            // 自分の手札から出したときは、押した札が飛ぶ。そうでなければ、出した人の手札の数の所から
            if (old) fly(old.rect, to, ghost(old.html, old.parent, old.rect.height), { uid });
            else fly(spot(move.seat, '.stat-hand'), to, ghost(bare(el), el.parentElement.className, to?.height), { uid, size: to });
            if (move.kind === 'raid') run(own(uid), [{ transform: 'scale(1.18)' }, { transform: 'scale(1)' }], TURN_MS, FLY_MS);
            break;
        }
        case 'leave':
        case 'bounce':
            // 自分の手札へ戻った札は、下の flipFrom が手札まで動かす
            if (el || !old) break;
            fly(old.rect, spot(move.seat, move.kind === 'bounce' ? '.stat-hand' : '.stat-deck'), ghost(old.html, old.parent, old.rect.height));
            break;
        case 'draw': {
            const delay = stagger();
            if (uid === null) {
                for (let i = 0; i < Math.min(move.count, MAX_STAGGER); i++) fly(spot(move.seat, '.stat-deck'), spot(move.seat, '.stat-hand'), BACK, { size: BACK_SIZE, delay: delay + STAGGER_MS * i });
            } else if (el && !old) {
                flown.add(uid);
                fly(spot(move.seat, '.stat-deck'), inHand(table, Motion.rectOf(el)), BACK, { uid, size: BACK_SIZE, delay });
            }
            break;
        }
        case 'discard':
            if (uid === null) fly(spot(move.seat, '.stat-hand'), Motion.rectOf(table.querySelector('.band')), BACK, { size: BACK_SIZE });
            else if (old && !el) fly(old.rect, spot(move.seat, '.stat-deck'), ghost(old.html, old.parent, old.rect.height));
            break;
        case 'life': {
            const band = Motion.rectOf(table.querySelector('.band'));
            for (let i = 0; i < Math.min(move.count, MAX_STAGGER); i++) fly(spot(move.seat, '.life'), band, BACK, { size: BACK_SIZE, delay: STAGGER_MS * 3 * i });
            run(`.head[data-seat="${move.seat}"] .life`, [{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }], FLY_MS);
            break;
        }
        case 'ap':
            run(`.head[data-seat="${move.seat}"] .ap`, [{ transform: 'scale(1)' }, { transform: 'scale(1.3)' }, { transform: 'scale(1)' }], TURN_MS);
            break;
        case 'attack':
        case 'block':
            run(own(uid), [{ transform: 'translateY(0)', zIndex: 2 }, { transform: `translateY(${toward * (move.kind === 'attack' ? 26 : 16)}px) scale(1.08)`, zIndex: 2, offset: 0.45 }, { transform: 'translateY(0)', zIndex: 2 }], LUNGE_MS);
            break;
        case 'rest':
        case 'ready': {
            const art = el?.querySelector('.k-art');
            const turned = move.kind === 'rest';
            // 絵のある札は絵を回す（横向きの位置は CSS と同じ）。文字の札は、軽く傾けて戻す
            if (art) {
                const base = turned ? 'translate(-50%, -50%) ' : '';
                run(`${own(uid)} .k-art`, [{ transform: `${base}rotate(${turned ? 0 : 90}deg)` }, { transform: `${base}rotate(${turned ? 90 : 0}deg)` }], TURN_MS);
            } else run(own(uid), [{ transform: `rotate(${turned ? -10 : 10}deg)` }, { transform: 'rotate(0)' }], TURN_MS);
            break;
        }
        default:
            break;
        }
    }
    // 位置が変わった札（移動・詰め直し・手札へ戻る）
    const rects = new Map([...before].map(([uid, each]) => [uid, each.rect]));
    const moved = Motion.flipFrom(rects, table, '[data-uid]', 'uid', { duration: FLY_MS, enter: null, exclude: (el) => flown.has(el.dataset.uid) });
    for (const animation of moved) keep(own(animation.effect?.target.dataset.uid), animation);
    if (moved.length) took(FLY_MS);
    return longest;
}
