/**
 * つよいの読み：見えていない札を、持たないマークと公開の情報に合う形で何度も配り直し、候補の札ごとに、ラウンドの終わりまで打って比べる。
 * ほかの人の本当の手札・本当の副官は使わない。回数で打ち切る。札は番号（マーク×13＋数字、52はジョーカー）で持つ
 */

import { PLAYERS, SUITS, DECK, JOKER, NO_TRUMP, mightyOf, rightJackOf, leftJackOf, killerOf, trumpOfSuit } from './game.js';

const JO = 52;
const id = (card) => (card === JOKER ? JO : SUITS.indexOf(card[1]) * 13 + '23456789TJQKA'.indexOf(card[0]));
const suit = (c) => (c === JO ? -1 : (c / 13) | 0);
const rank = (c) => (c === JO ? 15 : c % 13 + 2);
const FACE = Uint8Array.from({ length: 53 }, (_, c) => (c !== JO && c % 13 >= 8 ? 1 : 0));

// 切り札とルールで決まる値（special：マイティ・正ジャック・裏ジャックの強さ。cost：札を残す価値）
function table(contract, rules) {
    const mark = trumpOfSuit(contract.suit);
    const trump = mark ? SUITS.indexOf(mark) : -2;
    const special = new Int16Array(53);
    special[id(mightyOf(mark))] = 1000;
    if (mark) {
        special[id(rightJackOf(mark))] = 900;
        special[id(leftJackOf(mark))] = 800;
    }
    const cost = Float64Array.from({ length: 53 }, (_, c) => {
        if (special[c] === 1000) return 2.4;
        if (special[c] === 900 || c === JO) return 2.0;
        if (special[c] === 800) return 1.6;
        const r = rank(c);
        if (suit(c) === trump) return r === 14 ? 1.2 : r === 13 ? 0.9 : r === 12 ? 0.7 : 0.35 + r / 40;
        return r === 14 ? 0.8 : r === 13 ? 0.4 : r / 60;
    });
    return { trump, special, cost, killer: rules.jokerKiller ? id(killerOf(mark)) : -1, same2: !!rules.same2 };
}

// トリックで今いちばん強い札の、場の中の位置
function winnerAt(t, trick, lead) {
    let best = 0;
    let top = -1;
    let joker = false;
    let killer = -1;
    for (let i = 0; i < trick.length; i++) {
        const c = trick[i];
        if (c === JO) joker = true;
        if (c === t.killer) killer = i;
        const s = t.special[c] || (c === JO ? 700 : suit(c) === t.trump ? 100 + rank(c) : suit(c) === lead ? rank(c) : 0);
        if (s > top) { top = s; best = i; }
    }
    if (top >= 800) return best;
    if (joker) return killer >= 0 ? killer : best;
    if (t.same2) {
        let found = -1;
        let high = 0;
        for (let i = 1; i < trick.length; i++) {
            for (let j = 0; j < i; j++) if (rank(trick[i]) === rank(trick[j]) && rank(trick[i]) >= high) { high = rank(trick[i]); found = i; }
        }
        if (found >= 0) return found;
    }
    return best;
}

function legalOf(hand, trick, lead) {
    if (!trick.length) return hand;
    if (!hand.some(c => suit(c) === lead)) return hand;
    return hand.filter(c => c === JO || suit(c) === lead);
}

// 読みの中の打ち方（ふつうの戦略と同じ考え）。味方は、その席が知っていることで決める
function policy(s, t, seat, random, noise) {
    const hand = s.hands[seat];
    const legal = legalOf(hand, s.trick, s.lead);
    if (legal.length === 1) return legal[0];
    if (random() < noise) return legal[(random() * legal.length) | 0];
    const napSide = seat === s.nap || seat === s.adj;
    const known = s.shown ? s.adj : -1;
    const cost = t.cost;
    let weak = -1;
    let low = -1;
    for (const c of legal) {
        if (low < 0 || cost[c] < cost[low]) low = c;
        if (!t.special[c] && c !== JO && !FACE[c] && suit(c) !== t.trump && (weak < 0 || cost[c] < cost[weak])) weak = c;
    }
    const spare = weak >= 0 ? weak : low;

    if (!s.trick.length) {
        if (napSide) {
            let trumps = 0;
            let best = -1;
            let ace = -1;
            let aces = 0;
            for (const c of legal) {
                if (c === JO || t.special[c] === 1000) continue;
                if (suit(c) === t.trump) {
                    trumps++;
                    if (t.special[c] === 900) best = c;
                    else if (best < 0 || (t.special[best] !== 900 && cost[c] > cost[best])) best = c;
                } else if (rank(c) === 14 && random() * ++aces < 1) ace = c;
            }
            if (trumps >= 3) return best;
            if (ace >= 0) return ace;
        }
        return spare;
    }

    const at = winnerAt(t, s.trick, s.lead);
    const current = (s.leader + at) % PLAYERS;
    const ally = current === seat || (napSide ? current === s.nap || current === (seat === s.adj ? seat : known) : current !== s.nap && current !== known);
    let faces = 0;
    for (const c of s.trick) faces += FACE[c];
    const last = s.trick.length === PLAYERS - 1;
    if (current !== seat && ally) {
        if (last || t.special[s.trick[at]] || s.trick[at] === JO) {
            let feed = -1;
            for (const c of legal) if (FACE[c] && !t.special[c] && suit(c) !== t.trump && (feed < 0 || cost[c] > cost[feed])) feed = c;
            if (feed >= 0) return feed;
        }
        return spare;
    }
    let win = -1;
    for (const c of legal) {
        if (win >= 0 && cost[c] >= cost[win]) continue;
        s.trick.push(c);
        if (winnerAt(t, s.trick, s.lead) === s.trick.length - 1) win = c;
        s.trick.pop();
    }
    if (win >= 0 && (cost[win] <= 0.9 ? faces > 0 || last : faces >= 2 || (last && faces >= 1))) return win;
    return spare;
}

// card を出して進める。suitLead：ジョーカーで始めるときに出させるマーク
function play(s, t, card, suitLead) {
    const seat = s.turn;
    const hand = s.hands[seat];
    hand[hand.indexOf(card)] = hand[hand.length - 1];
    hand.pop();
    if (!s.trick.length) {
        s.leader = seat;
        s.lead = card === JO ? suitLead : suit(card);
    }
    s.trick.push(card);
    if (card === s.named) s.shown = true;
    if (s.trick.length < PLAYERS) {
        s.turn = (seat + 1) % PLAYERS;
        return;
    }
    const winner = (s.leader + winnerAt(t, s.trick, s.lead)) % PLAYERS;
    for (const c of s.trick) s.faces[winner] += FACE[c];
    s.trick.length = 0;
    s.turn = winner;
    if (s.first) {
        s.adj = winner === s.nap ? -1 : winner;
        s.shown = true;
        s.first = false;
    }
}

// ラウンドの終わりに、me に入る点
function added(s, contract, me) {
    const side = s.faces[s.nap] + (s.adj < 0 ? 0 : s.faces[s.adj]);
    const win = side >= contract.count;
    const unit = (win ? side - 12 : contract.count - side) * (contract.suit === NO_TRUMP ? 2 : 1);
    const share = s.adj < 0 ? (me === s.nap ? 4 : -1) : me === s.nap ? 2 : me === s.adj ? 1 : -1;
    return (win ? 1 : -1) * share * unit;
}

// 見えていない札を配る。slots の 0〜4 は席、5 は捨てた札。持たないマークは配らない。詰まったら null
function deal(cards, need, voids, weight, random) {
    const left = [...need];
    const out = [[], [], [], [], [], []];
    for (const card of cards) {
        const s = suit(card);
        let sum = 0;
        const w = left.map((n, x) => (n > 0 && !(x < PLAYERS && s >= 0 && voids[x] >> s & 1) ? n * weight(card, x) : 0));
        for (const v of w) sum += v;
        if (!sum) return null;
        let pick = random() * sum;
        let x = 0;
        while (pick >= w[x]) pick -= w[x++];
        out[x].push(card);
        left[x]--;
    }
    return out;
}

/**
 * candidates：[{ card, suit?, prior }]。それぞれを出したあと、ラウンドの終わりまで打った点の平均に prior を足し、いちばん高い候補を返す。
 * voids[席]：持たないと分かっているマークの集合。odds[席]：副官である見込み
 * 回数の first の割合を全部の候補に使い、残りは上位 keepers 個だけで打つ
 */
export function choose(view, candidates, voids, odds, random, options) {
    const me = view.you;
    const nap = view.contract.seat;
    const t = table(view.contract, view.rules);
    const seen = new Set([...view.hand, ...view.played, ...view.discards, ...view.trick.map(p => p.card)]);
    const unseen = DECK.filter(c => !seen.has(c)).map(id);
    const need = view.players.map((p, x) => (x === me ? 0 : p.count));
    need.push(Math.max(0, unseen.length - need.reduce((a, b) => a + b, 0)));
    const masks = voids.map(set => [...set].reduce((m, mark) => m | 1 << SUITS.indexOf(mark), 0));
    const byCard = view.adjutantMode === 'card';
    const named = byCard ? id(view.adjutantCard) : -1;
    // 指名の札を持つ人が、まだ分からないか
    const open = byCard && unseen.includes(named) && !view.revealed && !view.youAlone;
    let adjutant = -1;
    if (view.revealed) adjutant = view.adjutant ?? -1;
    else if (view.youAdjutant) adjutant = me;
    const first = view.adjutantMode === 'first' && !view.revealed;
    // ナポレオンは、切り札と強い札を持ちやすい。捨てた札には、絵札と強い札が少ない
    const strong = (c) => t.special[c] > 0 || c === JO || suit(c) === t.trump;
    const weight = (c, x) => (x === nap ? (strong(c) ? options.napoleon : 1) : x === PLAYERS ? (strong(c) || FACE[c] ? 0.1 : 1) : 1);
    const trick = view.trick.map(p => id(p.card));
    const lead = view.trick.length ? SUITS.indexOf(view.trick[0].card === JOKER ? view.trick[0].suit : view.trick[0].card[1]) : -1;
    const mine = view.hand.map(id);
    const faces = view.players.map(p => p.faces);

    let alive = candidates.map((_, m) => m);
    const firstWorlds = Math.max(1, Math.ceil(options.rollouts * options.first / candidates.length));
    const keepers = Math.min(options.keepers, candidates.length);
    const worlds = firstWorlds + Math.floor(options.rollouts * (1 - options.first) / keepers);
    const total = candidates.map(() => 0);
    const ranked = (n) => [...alive].sort((a, b) => total[b] + n * candidates[b].prior - total[a] - n * candidates[a].prior);
    for (let w = 0; w < worlds; w++) {
        if (w === firstWorlds) alive = ranked(firstWorlds).slice(0, keepers);
        // 副官を先に決めてから（見込みに比例）、残りを配る
        let holder = -1;
        if (open) {
            let pick = random();
            for (let x = 0; x < PLAYERS; x++) {
                if (!odds[x]) continue;
                holder = x;
                if (pick < odds[x]) break;
                pick -= odds[x];
            }
            if (holder >= 0 && !need[holder]) holder = -1;
        }
        const cards = holder < 0 ? [...unseen] : unseen.filter(c => c !== named);
        for (let i = cards.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            const c = cards[i]; cards[i] = cards[j]; cards[j] = c;
        }
        const want = holder < 0 ? need : need.map((n, x) => (x === holder ? n - 1 : n));
        let dealt = null;
        for (let k = 0; k < 4 && !dealt; k++) dealt = deal(cards, want, masks, weight, random);
        if (!dealt) dealt = deal(cards, want, [0, 0, 0, 0, 0], weight, random);
        if (holder >= 0) dealt[holder].push(named);
        let adj = adjutant;
        if (byCard && !view.revealed && !view.youAdjutant && !view.youAlone) adj = dealt.findIndex((h, x) => x < PLAYERS && x !== nap && x !== me && h.includes(named));
        const seed = Math.floor(random() * 4294967296) >>> 0;
        for (const m of alive) {
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const s = {
                hands: dealt.slice(0, PLAYERS).map((h, seat) => (seat === me ? [...mine] : [...h])),
                trick: [...trick], lead, leader: (me - trick.length + PLAYERS) % PLAYERS, turn: me,
                faces: [...faces], nap, adj, named, shown: view.revealed, first
            };
            const cand = candidates[m];
            play(s, t, id(cand.card), cand.suit ? SUITS.indexOf(cand.suit) : -1);
            while (s.hands[s.turn].length) play(s, t, policy(s, t, s.turn, rng, options.noise), (rng() * 4) | 0);
            total[m] += added(s, view.contract, me);
        }
    }
    return candidates[ranked(worlds)[0]];
}
