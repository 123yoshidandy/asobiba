/**
 * つよいの読み：見えていない札を何度も配り直し、打てる手ごとに、勝負が決まるまで打って、負けにくい手を選ぶ。
 * ほかの人の手札の中身・山札の並びは使わない。回数で打ち切る。
 * 札は 0〜35 の番号（9で割った商がスート、余りが数字）で持つ
 */

import { DECK, SUITS, HAND_SIZE, MAX_TABLE } from './game.js';

const INDEX = new Map(DECK.map((card, i) => [card, i]));
const rank = (c) => c % 9;
const suit = (c) => c / 9 | 0;
const power = (c, trump) => c % 9 + (suit(c) === trump ? 9 : 0);
const beats = (d, a, trump) => (suit(d) === suit(a) ? d > a : suit(d) === trump);

const nextActive = (s, seat) => {
    const n = s.hands.length;
    for (let i = 1; i <= n; i++) {
        const next = (seat + i) % n;
        if (s.hands[next].length) return next;
    }
    return -1;
};

// 1回の攻めを終える（game.js の endRound と同じ）
function endRound(s, took) {
    const { attacker, defender, hands } = s;
    if (took) for (const slot of s.table) {
        hands[defender].push(slot.a);
        if (slot.d >= 0) hands[defender].push(slot.d);
    }
    s.table = [];
    const n = hands.length;
    for (let i = 0; i <= n; i++) {
        const seat = i === n ? defender : (attacker + i) % n;
        if (i < n && seat === defender) continue;
        while (hands[seat].length < HAND_SIZE && s.stock.length) hands[seat].push(s.stock.pop());
    }
    let active = 0;
    let last = -1;
    for (let p = 0; p < n; p++) if (hands[p].length) { active++; last = p; }
    if (active <= 1) {
        s.over = true;
        s.loser = active ? last : -1;
        return;
    }
    s.attacker = nextActive(s, took ? defender : (defender + n - 1) % n);
    s.defender = nextActive(s, s.attacker);
    s.cap = Math.min(MAX_TABLE, hands[s.defender].length);
    s.phase = 0;
}

const hasRank = (table, r) => table.some(slot => rank(slot.a) === r || (slot.d >= 0 && rank(slot.d) === r));

// 手を当てる。command は { type, cards?, card?, slot? }
function apply(s, command) {
    const { type } = command;
    if (type === 'take') return endRound(s, true);
    if (type === 'done') return endRound(s, false);
    const seat = type === 'attack' ? s.attacker : s.defender;
    const hand = s.hands[seat];
    if (type === 'attack') {
        for (const card of command.cards) {
            hand.splice(hand.indexOf(card), 1);
            s.table.push({ a: card, d: -1 });
        }
        s.phase = 1;
        return;
    }
    hand.splice(hand.indexOf(command.card), 1);
    if (type === 'transfer') {
        s.table.push({ a: command.card, d: -1 });
        s.attacker = seat;
        s.defender = nextActive(s, seat);
        s.cap = Math.min(MAX_TABLE, s.hands[s.defender].length);
        return;
    }
    s.table[command.slot].d = command.card;
    if (s.table.every(slot => slot.d >= 0)) {
        s.phase = 0;
        const attack = s.hands[s.attacker];
        if (s.table.length >= s.cap || !attack.some(c => hasRank(s.table, rank(c)))) endRound(s, false);
    }
}

// 読みの中の打ち方
function policy(s, random, options) {
    const { trump } = s;
    if (s.phase === 0) {
        const hand = s.hands[s.attacker];
        let best = -1;
        let score = Infinity;
        for (const c of hand) {
            if (s.table.length && !hasRank(s.table, rank(c))) continue;
            // 切り札は、山札があるうちは足さない
            if (s.table.length && suit(c) === trump && (s.stock.length || hand.length > options.trumpAt)) continue;
            const value = power(c, trump) + random() * options.noise;
            if (value < score) { score = value; best = c; }
        }
        if (best < 0) return apply(s, { type: 'done' });
        const cards = [best];
        if (!s.table.length && suit(best) !== trump) {
            for (const c of hand) if (c !== best && rank(c) === rank(best) && suit(c) !== trump && cards.length < s.cap) cards.push(c);
        }
        return apply(s, { type: 'attack', cards });
    }
    // 守る：受けていない札を、強いものから、いちばん弱い札で受ける
    const hand = s.hands[s.defender];
    let slot = -1;
    let started = false;
    for (let i = 0; i < s.table.length; i++) {
        if (s.table[i].d >= 0) { started = true; continue; }
        if (slot < 0 || power(s.table[i].a, trump) > power(s.table[slot].a, trump)) slot = i;
    }
    const attack = s.table[slot].a;
    let cover = -1;
    for (const c of hand) if (beats(c, attack, trump) && (cover < 0 || power(c, trump) < power(cover, trump))) cover = c;
    if (cover < 0) return apply(s, { type: 'take' });
    if (!started && s.stock.length && suit(cover) === trump && suit(attack) !== trump && rank(attack) <= 4 && random() < options.take) return apply(s, { type: 'take' });
    return apply(s, { type: 'defend', slot, card: cover });
}

function shuffle(list, random) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
}

/**
 * commands：手（手札の場所ではなく、札の名前で指す）。負けない割合に priors を足した値がいちばん高い手の位置を返す。
 * 回数の first の割合を全部の手に使い、残りは上位 keepers 個だけで打つ
 */
export function choose(view, commands, priors, random, options) {
    const me = view.you;
    const trump = SUITS.indexOf(view.trump);
    const moves = commands.map(c => ({
        type: c.type, slot: c.slot, card: c.card === undefined ? undefined : INDEX.get(c.card), cards: c.cards?.map(x => INDEX.get(x))
    }));
    const seen = new Set([...view.hand, ...view.discard]);
    view.table.forEach(slot => { seen.add(slot.attack); if (slot.defense) seen.add(slot.defense); });
    view.known.forEach((list, seat) => { if (seat !== me) list.forEach(card => seen.add(card)); });
    if (view.trumpInStock) seen.add(view.trumpInStock);
    const unseen = DECK.filter(card => !seen.has(card)).map(c => INDEX.get(c));
    const known = view.known.map(list => list.map(c => INDEX.get(c)));
    const hand = view.hand.map(c => INDEX.get(c));
    const table = view.table.map(slot => ({ a: INDEX.get(slot.attack), d: slot.defense ? INDEX.get(slot.defense) : -1 }));

    let alive = moves.map((_, m) => m);
    const first = Math.max(1, Math.ceil(options.rollouts * options.first / moves.length));
    const keepers = Math.min(options.keepers, moves.length);
    const worlds = first + Math.floor(options.rollouts * (1 - options.first) / keepers);
    const total = moves.map(() => 0);
    const ranked = (n) => [...alive].sort((a, b) => total[b] + n * priors[b] - total[a] - n * priors[a]);
    for (let w = 0; w < worlds; w++) {
        if (w === first) alive = ranked(first).slice(0, keepers);
        const pool = shuffle([...unseen], random);
        let at = 0;
        const hands = view.players.map((p, seat) => (seat === me ? hand : [...known[seat], ...pool.slice(at, at += Math.max(0, p.count - known[seat].length))]));
        const stock = pool.slice(at);
        // めくった切り札は、山札の最後に引かれる
        if (view.trumpInStock) stock.unshift(INDEX.get(view.trumpInStock));
        const seed = Math.floor(random() * 4294967296) >>> 0;
        for (const m of alive) {
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const s = {
                trump, hands: hands.map(h => h.slice()), stock: stock.slice(), table: table.map(slot => ({ a: slot.a, d: slot.d })),
                attacker: view.attacker, defender: view.defender, cap: view.cap, phase: view.phase === 'attack' ? 0 : 1, over: false, loser: -1
            };
            apply(s, moves[m]);
            for (let i = 0; i < 600 && !s.over; i++) policy(s, rng, options);
            // 負けなければ1（決まらなかったときは0.5）
            total[m] += s.over ? (s.loser === me ? 0 : 1) : 0.5;
        }
    }
    return ranked(worlds)[0];
}
