/**
 * つよいの読み：見えていない札（ほかの人の手札と山札）を何度も配り直し、候補の札ごとに
 * ラウンドの終わりまで打って比べる。本当の手札や山札の順は使わない。回数で打ち切る
 */

import { SUITS, RANKS, MAX_TRICKS, JOKER, isJoker, pointsOf, suitOf } from './game.js';

// 札は番号（スート * 13 + 数字）で持つ。ジョーカーは 52
const WILD = 52;
const toId = (card) => (isJoker(card) ? WILD : SUITS.indexOf(suitOf(card)) * 13 + RANKS.indexOf(card[0]));
const toCard = (id) => (id === WILD ? JOKER : RANKS[id % 13] + SUITS[(id / 13) | 0]);
const POINTS = Array.from({ length: 53 }, (_, id) => pointsOf(toCard(id)));
const suitId = (id) => (id === WILD ? -1 : (id / 13) | 0);
const strength = (id) => (id === WILD ? 13 : id % 13);

function shuffleWith(list, random) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
}

// 読みの中の打ち方：親でなければ一番強い札で場を取り、親なら手札の多いスートの一番高い札から出す。揺れを足す
function policy(s, random, care) {
    const hand = s.hands[s.turn];
    const lead = s.trick === 0 || s.lead < 0;
    const n = [0, 0, 0, 0];
    if (lead) for (const c of hand) if (c !== WILD) n[suitId(c)]++;
    let best = -1;
    let value = -Infinity;
    let wild = false;
    for (const c of hand) {
        if (c === WILD) { wild = true; continue; }
        if (!lead && suitId(c) !== s.lead) continue;
        const v = (lead ? n[suitId(c)] * 20 : 0) + strength(c) + random() * care;
        if (v > value) { value = v; best = c; }
    }
    if (wild && (best < 0 || hand.length <= 2)) return WILD;
    return best;
}

function takeCard(s, random) {
    if (!s.stock.length) {
        if (!s.used.length) return -1;
        s.stock = shuffleWith(s.used, random);
        s.used = [];
    }
    return s.stock.pop();
}

function advance(s) {
    const next = (s.turn + 1) % s.hands.length;
    if (next !== s.leader) { s.turn = next; return; }
    // 場の札を取る人が次の親
    for (const c of s.table) s.used.push(c);
    s.table.length = 0;
    s.trick = 0;
    s.leader = s.turn = s.best;
    if (++s.trickNo > MAX_TRICKS) s.over = true;
}

// 場に1枚出す（手札からは、もう抜いてある）
function put(s, card) {
    if (s.trick === 0) {
        s.lead = suitId(card);
        s.best = s.turn;
        s.top = card;
    } else if (s.top !== WILD && (card === WILD || (suitId(card) === s.lead && strength(card) > strength(s.top)))) {
        s.best = s.turn;
        s.top = card;
    }
    s.table.push(card);
    s.trick++;
}

function playCard(s, card, random) {
    const hand = s.hands[s.turn];
    hand[hand.indexOf(card)] = hand[hand.length - 1];
    hand.pop();
    put(s, card);
    // CPU は宣言を忘れるが、読みの中では忘れないと見る
    if (!hand.length) { s.over = true; return; }
    advance(s);
}

function drawUntil(s, random) {
    const hand = s.hands[s.turn];
    for (;;) {
        const card = takeCard(s, random);
        if (card < 0) { advance(s); return; }
        if (card === WILD || suitId(card) === s.lead) {
            put(s, card);
            advance(s);
            return;
        }
        hand.push(card);
    }
}

// horizon 回の場まで打つ（長引くラウンドは、そのときの手札の点で比べる）
function rollout(s, random, care, horizon) {
    const last = s.trickNo + horizon;
    for (let step = 0; step < 600 && !s.over && s.trickNo < last; step++) {
        const card = policy(s, random, care);
        if (card >= 0) playCard(s, card, random);
        else drawUntil(s, random);
    }
}

// ラウンドの終わりの値打ち
function valueOf(s, view, scale) {
    const me = view.you;
    const totals = s.hands.map((hand, seat) => view.players[seat].score + hand.reduce((sum, c) => sum + POINTS[c], 0));
    const rival = Math.min(...totals.filter((_, i) => i !== me));
    const margin = rival - totals[me];
    const left = view.rounds - view.round;
    if (left <= 0) return (margin >= 0 ? 1 : 0) + margin * 0.0002;
    return 1 / (1 + Math.exp(-margin / (scale * Math.sqrt(left))));
}

// cards：候補の札の並び。見えていない札を配り直して最後まで打ち、値打ちの平均を返す
export function evaluate(view, cards, random, { worlds, care, scale, horizon }) {
    const mine = view.hand.map(toId);
    const trick = view.trick.map(t => toId(t.card));
    const known = new Set([...view.hand, ...view.played]);
    const all = [...Array(view.joker ? 53 : 52).keys()];
    let unseen = all.filter(id => !known.has(toCard(id)));
    // 使い終わった札（場の札でないもの）。山札が混ぜ直されたあとは、見えていない札に戻っている
    let used = view.played.map(toId).filter(id => !trick.includes(id) && !mine.includes(id));
    const needed = view.stock + view.players.reduce((n, p, seat) => (seat === view.you ? n : n + p.count), 0);
    if (unseen.length < needed) {
        unseen = [...new Set([...unseen, ...used])];
        used = [];
    } else {
        used = used.slice(0, Math.max(0, unseen.length + used.length - needed));
    }
    const total = cards.map(() => 0);
    let base = null;
    if (trick.length) {
        base = { lead: suitId(trick[0]), best: view.leader, top: trick[0] };
        view.trick.forEach((t, i) => {
            const c = trick[i];
            if (i && base.top !== WILD && (c === WILD || (suitId(c) === base.lead && strength(c) > strength(base.top)))) {
                base.best = t.seat;
                base.top = c;
            }
        });
    }
    for (let w = 0; w < worlds; w++) {
        const pool = shuffleWith([...unseen], random);
        const hands = view.players.map((p, seat) => (seat === view.you ? mine : pool.splice(0, p.count)));
        const seed = Math.floor(random() * 4294967296) >>> 0;
        cards.forEach((card, m) => {
            const s = {
                hands: hands.map(h => [...h]), stock: [...pool], used: [...used], table: [...trick], trick: trick.length,
                trickNo: view.trickNo, leader: view.leader, turn: view.you, over: false,
                lead: base?.lead ?? -1, best: base?.best ?? view.you, top: base?.top ?? -1
            };
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            playCard(s, toId(card), rng);
            rollout(s, rng, care, horizon);
            total[m] += valueOf(s, view, scale);
        });
    }
    return total.map(v => v / worlds);
}
