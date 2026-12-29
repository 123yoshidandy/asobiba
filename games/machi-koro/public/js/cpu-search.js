/**
 * つよい CPU の試し打ち（DOM に依存しない）
 * 街コロには隠す情報がなく、分からないのはこの先のサイコロだけ。
 * 手ごとに、軽い盤面の写しを自前の乱数で最後まで進めて、勝つ割合の高い手を選ぶ
 * 対局そのものは読むだけで、ゲームの乱数は使わない
 */

import { createRandom } from './random.js';
import { ESTABLISHMENTS, ESTABLISHMENT_ORDER, LANDMARKS, LANDMARK_ORDER } from './game.js';

// steps は1手を選ぶときに試し打ちで進める手番の合計（打ち切りは時間でなく数で）
export const SEARCH = { steps: 20000, trades: 5 };
// オンラインは、CPU の手を人の番まで続けて計算するので、少なくする
export const ONLINE_SEARCH = { ...SEARCH, steps: 8000 };

const KEYS = ESTABLISHMENT_ORDER;
const K = KEYS.length;
const CARD = KEYS.map(k => ESTABLISHMENTS[k]);
const id = (key) => KEYS.indexOf(key);
const WHEAT = id('wheat'), RANCH = id('ranch'), BAKERY = id('bakery'), CAFE = id('cafe'), STORE = id('store'), FOREST = id('forest');
const STADIUM = id('stadium'), TV = id('tv'), BUSINESS = id('business'), CHEESE = id('cheese'), FURNITURE = id('furniture');
const MINE = id('mine'), FAMILY = id('family'), APPLE = id('apple'), MARKET = id('market');
const STATION = 0, MALL = 1, PARK = 2, TOWER = 3;
const COST = LANDMARK_ORDER.map(k => LANDMARKS[k].cost);
const ALL = (1 << LANDMARK_ORDER.length) - 1;
const MALL_CARDS = [BAKERY, CAFE, STORE, FAMILY];
// 出目ごとに働く施設
const HITS = Array.from({ length: 13 }, (_, sum) => KEYS.map((_, k) => k).filter(k => CARD[k].rolls.includes(sum)));
// 施設ごとの、1個と2個で振ったときに当たる確率
const DIST = [null,
    Array.from({ length: 13 }, (_, s) => (s >= 1 && s <= 6 ? 1 / 6 : 0)),
    Array.from({ length: 13 }, (_, s) => (s >= 2 ? (6 - Math.abs(s - 7)) / 36 : 0))];
const P = [null, 1, 2].map(d => (d ? CARD.map(c => c.rolls.reduce((s, r) => s + DIST[d][r], 0)) : null));

const has = (p, i) => (p.marks >> i) & 1;

// ---- 盤面 ----

function snapshot(game) {
    return {
        n: game.players.length,
        players: game.players.map(p => ({
            coins: p.coins,
            cards: KEYS.map(k => p.cards[k] ?? 0),
            marks: LANDMARK_ORDER.reduce((m, k, i) => (p.landmarks[k] ? m | (1 << i) : m), 0)
        })),
        supply: KEYS.map(k => game.supply[k]),
        current: game.current,
        dice: game.dice.reduce((s, d) => s + d, 0),
        count: game.dice.length,
        doubles: game.dice.length === 2 && game.dice[0] === game.dice[1],
        park: game.parkAtRoll,
        pending: [...game.pending],
        winner: null
    };
}

const copy = (s) => ({
    ...s,
    players: s.players.map(p => ({ coins: p.coins, cards: p.cards.slice(), marks: p.marks })),
    supply: s.supply.slice(),
    pending: s.pending.slice()
});

// 施設1つが働いたときのコイン
function income(p, k, n) {
    if (k === CHEESE) return 3 * p.cards[RANCH];
    if (k === FURNITURE) return 3 * (p.cards[FOREST] + p.cards[MINE]);
    if (k === MARKET) return 2 * (p.cards[WHEAT] + p.cards[APPLE]);
    if (k === STADIUM) return 2 * (n - 1);
    return CARD[k].gain + (has(p, MALL) && MALL_CARDS.includes(k) ? 1 : 0);
}

function pay(s, from, to, owed) {
    const amount = Math.min(owed, s.players[from].coins);
    s.players[from].coins -= amount;
    s.players[to].coins += amount;
}

function throwDice(s, count, random) {
    const a = 1 + Math.floor(random() * 6);
    const b = count === 2 ? 1 + Math.floor(random() * 6) : 0;
    s.dice = a + b;
    s.count = count;
    s.doubles = a === b;
}

// 出目の施設が働く（順番は本番と同じ：赤 → 緑と青 → 紫）
function resolve(s) {
    const { n, current } = s;
    const hits = HITS[s.dice];
    for (let k = 1; k < n; k++) {
        const who = (current - k + n) % n;
        const owner = s.players[who];
        for (const c of hits) if (CARD[c].color === 'red' && owner.cards[c]) pay(s, current, who, owner.cards[c] * income(owner, c, n));
    }
    for (let k = 0; k < n; k++) {
        const who = (current + k) % n;
        const owner = s.players[who];
        for (const c of hits) {
            const color = CARD[c].color;
            if (owner.cards[c] && (color === 'blue' || (color === 'green' && who === current))) owner.coins += owner.cards[c] * income(owner, c, n);
        }
    }
    s.pending = [];
    if (s.dice !== 6) return;
    const me = s.players[current];
    if (me.cards[STADIUM]) for (let k = 1; k < n; k++) pay(s, (current - k + n) % n, current, 2);
    if (me.cards[TV]) s.pending.push('tv');
    if (me.cards[BUSINESS]) s.pending.push('trade');
}

// テレビ局は、コインの多い人（同じならランドマークの多い人）から取る
function richest(s) {
    let best = -1;
    for (let i = 0; i < s.n; i++) {
        if (i === s.current) continue;
        const p = s.players[i];
        if (best < 0 || p.coins > s.players[best].coins || (p.coins === s.players[best].coins && built(p) > built(s.players[best]))) best = i;
    }
    return best;
}

const built = (p) => has(p, 0) + has(p, 1) + has(p, 2) + has(p, 3);

function swap(s, target, give, take) {
    const me = s.players[s.current];
    const other = s.players[target];
    me.cards[give]--;
    other.cards[give]++;
    other.cards[take]--;
    me.cards[take]++;
}

function build(s, k, landmark) {
    const me = s.players[s.current];
    if (landmark) {
        me.coins -= COST[k];
        me.marks |= 1 << k;
        if (me.marks === ALL) s.winner = s.current;
    } else {
        me.coins -= CARD[k].cost;
        me.cards[k]++;
        s.supply[k]--;
    }
}

function endTurn(s) {
    if (s.winner === null && !(s.doubles && s.park)) s.current = (s.current + 1) % s.n;
}

// ---- 試し打ちの打ち方（つよいの見込みの考え方を、軽く計算する） ----

// 自分の番に、d 個で振るときの見込み
function ownValue(s, seat, d) {
    const me = s.players[seat];
    const p = P[d];
    let value = 0;
    for (let k = 0; k < K; k++) {
        if (me.cards[k] && (CARD[k].color === 'blue' || CARD[k].color === 'green')) value += p[k] * me.cards[k] * income(me, k, s.n);
    }
    let rival = 0;
    for (let i = 0; i < s.n; i++) {
        if (i === seat) continue;
        const o = s.players[i];
        if (o.cards[CAFE]) value -= p[CAFE] * o.cards[CAFE] * income(o, CAFE, s.n);
        if (o.cards[FAMILY]) value -= p[FAMILY] * o.cards[FAMILY] * income(o, FAMILY, s.n);
        if (me.cards[STADIUM]) value += p[STADIUM] * Math.min(2, o.coins);
        rival = Math.max(rival, o.coins);
    }
    if (me.cards[TV]) value += p[TV] * Math.min(5, rival);
    if (d === 2 && has(me, PARK)) value *= 7 / 6;
    if (has(me, TOWER)) value += Math.max(0.3, Math.abs(value) * 0.15);
    return value;
}

// 1周あたりの見込み
function perRound(s, seat) {
    const me = s.players[seat];
    let value = ownValue(s, seat, 1);
    if (has(me, STATION)) value = Math.max(value, ownValue(s, seat, 2));
    for (let i = 0; i < s.n; i++) {
        if (i === seat) continue;
        const o = s.players[i];
        const p = P[has(o, STATION) ? 2 : 1];
        for (let k = 0; k < K; k++) {
            if (!me.cards[k]) continue;
            if (CARD[k].color === 'blue') value += p[k] * me.cards[k] * income(me, k, s.n);
            else if (CARD[k].color === 'red') value += p[k] * me.cards[k] * Math.min(income(me, k, s.n), o.coins + 2);
        }
    }
    return value;
}

function chooseBuild(s) {
    const seat = s.current;
    const me = s.players[seat];
    let remaining = 0;
    for (let i = 0; i < 4; i++) if (!has(me, i)) remaining += COST[i];
    const rounds = (need, per) => (need <= 0 ? 0 : need / Math.max(0.3, per));
    let bestScore = rounds(remaining - me.coins, perRound(s, seat));
    const usual = bestScore;
    let best = null;
    for (let k = 0; k < K; k++) {
        const card = CARD[k];
        if (!s.supply[k] || me.coins < card.cost || (card.color === 'purple' && me.cards[k])) continue;
        me.cards[k]++;
        me.coins -= card.cost;
        const score = rounds(remaining - me.coins, perRound(s, seat));
        me.cards[k]--;
        me.coins += card.cost;
        if (score < bestScore - 1e-9) {
            bestScore = score;
            best = { k, landmark: false };
        }
    }
    for (let i = 0; i < 4; i++) {
        if (has(me, i) || me.coins < COST[i]) continue;
        if (me.marks === (ALL ^ (1 << i))) return { k: i, landmark: true };
        me.marks |= 1 << i;
        me.coins -= COST[i];
        const score = rounds(remaining - COST[i] - me.coins, perRound(s, seat)) - 0.05 - usual * 0.02;
        me.marks &= ~(1 << i);
        me.coins += COST[i];
        if (score < bestScore - 1e-9) {
            bestScore = score;
            best = { k: i, landmark: true };
        }
    }
    return best;
}

// 今の手番の、紫の処理と建てるところ
function finishTurn(s) {
    for (const next of s.pending) if (next === 'tv') pay(s, richest(s), s.current, 5);
    s.pending = [];
    const choice = chooseBuild(s);
    if (choice) build(s, choice.k, choice.landmark);
    endTurn(s);
}

function playTurn(s, random) {
    const seat = s.current;
    const me = s.players[seat];
    const dice = has(me, STATION) && ownValue(s, seat, 2) > ownValue(s, seat, 1) ? 2 : 1;
    s.park = has(me, PARK) === 1;
    throwDice(s, dice, random);
    if (has(me, TOWER) && wantsReroll(s)) throwDice(s, dice, random);
    resolve(s);
    finishTurn(s);
}

// 出た目の得が、見込みより悪ければ振り直す
function wantsReroll(s) {
    const seat = s.current;
    const me = s.players[seat];
    const gain = (sum) => {
        let value = 0;
        for (const c of HITS[sum]) {
            const color = CARD[c].color;
            if (me.cards[c] && (color === 'blue' || color === 'green')) value += me.cards[c] * income(me, c, s.n);
            if (color === 'red') for (let i = 0; i < s.n; i++) if (i !== seat && s.players[i].cards[c]) value -= s.players[i].cards[c] * income(s.players[i], c, s.n);
        }
        if (sum === 6) {
            let rival = 0;
            for (let i = 0; i < s.n; i++) {
                if (i === seat) continue;
                if (me.cards[STADIUM]) value += Math.min(2, s.players[i].coins);
                rival = Math.max(rival, s.players[i].coins);
            }
            if (me.cards[TV]) value += Math.min(5, rival);
        }
        return value;
    };
    let expected = 0;
    for (let sum = 1; sum <= 12; sum++) if (DIST[s.count][sum]) expected += DIST[s.count][sum] * gain(sum);
    return gain(s.dice) + (s.doubles && has(me, PARK) ? expected : 0) < expected - 0.25;
}

// ---- 手を選ぶ ----

// 候補の手を打って、その手番の終わりまで進める
function apply(s, command, random) {
    const me = s.players[s.current];
    switch (command.type) {
        case 'roll':
            s.park = has(me, PARK) === 1;
            throwDice(s, command.dice, random);
            if (has(me, TOWER) && wantsReroll(s)) throwDice(s, s.count, random);
            resolve(s);
            return finishTurn(s);
        case 'reroll':
            throwDice(s, s.count, random);
            resolve(s);
            return finishTurn(s);
        case 'keep':
            resolve(s);
            return finishTurn(s);
        case 'tv':
            pay(s, command.target, s.current, 5);
            return finishTurn(s);
        case 'trade':
            swap(s, command.target, id(command.give), id(command.take));
            return finishTurn(s);
        case 'skipTrade':
            return finishTurn(s);
        default: {
            if (command.type === 'build') {
                const landmark = LANDMARK_ORDER.indexOf(command.card);
                build(s, landmark >= 0 ? landmark : id(command.card), landmark >= 0);
            }
            return endTurn(s);
        }
    }
}

const progress = (p) => (COST.reduce((sum, cost, i) => sum + (has(p, i) ? cost : 0), 0) + Math.min(p.coins, 30) * 0.5) / 52;

// 回の終わりまで進めて、seat から見た値を返す
function playOut(s, seat, command, random) {
    apply(s, command, random);
    let turns = 1;
    while (s.winner === null && turns < 200) {
        playTurn(s, random);
        turns++;
    }
    let rival = 0;
    for (let i = 0; i < s.n; i++) if (i !== seat) rival = Math.max(rival, progress(s.players[i]));
    return { value: (s.winner === seat ? 1 : 0) + 0.15 * (progress(s.players[seat]) - rival), turns };
}

// 半分ずつ絞りながら、同じ乱数で試し打ちして、勝つ割合の高い手を選ぶ。usual は同じくらいなら選ぶ手
export function search(game, seat, commands, usual, rand, settings = SEARCH) {
    const start = snapshot(game);
    const same = JSON.stringify(usual);
    let entries = commands.map(command => ({ command, total: 0, count: 0, prior: JSON.stringify(command) === same ? 0.02 : 0 }));
    const stages = Math.ceil(Math.log2(entries.length));
    const score = (e) => e.total / e.count + e.prior;
    for (let stage = 0; stage < stages; stage++) {
        let spent = 0;
        do {
            const seed = Math.floor(rand() * 4294967296);
            for (const entry of entries) {
                const { value, turns } = playOut(copy(start), seat, entry.command, createRandom(seed));
                entry.total += value;
                entry.count++;
                spent += turns;
            }
        } while (spent < settings.steps / stages);
        entries.sort((a, b) => score(b) - score(a));
        entries = entries.slice(0, Math.ceil(entries.length / 2));
    }
    return entries[0].command;
}
