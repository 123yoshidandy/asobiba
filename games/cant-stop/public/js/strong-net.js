/**
 * つよい CPU（DOM に依存しない）：局面の勝つ見込みを小さいニューラルネット（入力80・隠れ層40）で見積もる
 * - 組は、進めたあとの見込みがいちばん高いものを選ぶ
 * - 続けるかは、「止めた場合」と「次の出目（126通り）ごとに一番よい進め方をした場合の平均」を比べる
 * 次に出る目（ゲームの乱数）は見ない。相手が2人以上のときは、列ごとにいちばん進んでいる相手を相手とみなす
 */

import { COLUMNS, COLUMN_LENGTH, COLUMNS_TO_WIN, MAX_RUNNERS, PAIRINGS } from './game.js';
import { HIDDEN, SCALE, WEIGHTS } from './strong-weights.js';

const IN = 80;
const N = COLUMNS.length;
const LEN = COLUMNS.map(c => COLUMN_LENGTH[c]);
const NONE = new Array(N).fill(-1);

// 4つのダイスの出目（並びを除く126通り）と、その出やすさ（1296分の w）。和は列の番号（和−2）
const DICE = (() => {
    const map = new Map();
    for (let code = 0; code < 1296; code++) {
        const d = [0, 1, 2, 3].map(i => Math.floor(code / 6 ** i) % 6);
        const key = [...d].sort().join('');
        if (map.has(key)) map.get(key).w++;
        else map.set(key, { w: 1, pairs: PAIRINGS.map(([a, b]) => [d[a[0]] + d[a[1]], d[b[0]] + d[b[1]]]) });
    }
    return [...map.values()];
})();

let net = null;
function load() {
    if (net) return net;
    const bytes = atob(WEIGHTS);
    const all = new Float64Array(bytes.length / 2);
    for (let i = 0; i < all.length; i++) {
        const v = bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8);
        all[i] = (v << 16 >> 16) / SCALE;
    }
    let at = 0;
    const take = n => all.subarray(at, at += n);
    net = { w1: take(IN * HIDDEN), b1: take(HIDDEN), w2: take(HIDDEN), b2: take(1)[0] };
    return net;
}

const bustCache = new Map();
function bust(mask) {
    let p = bustCache.get(mask);
    if (p !== undefined) return p;
    const w = DICE.reduce((sum, d) => sum + (d.pairs.some(([x, y]) => mask & ((1 << x) | (1 << y))) ? 0 : d.w), 0);
    p = w / 1296;
    bustCache.set(mask, p);
    return p;
}

const tops = run => run.reduce((t, pos, c) => t + (pos >= LEN[c] ? 1 : 0), 0);

const best3 = values => values.sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0) / 3;

// 局面 st（手番の人から見た { me, opp, claimed（-1 なし・0 自分・1 相手）, mine, theirs }）とランナー run（本数 n）の、
// 入力のうち0でないもの（番号と値）。学習の道具（scripts/train-strong.mjs）も使う
export function features(st, run, n) {
    const list = [];
    const push = (i, v) => {
        if (v) list.push([i, v]);
    };
    let top = 0;
    let mask = 0;
    const now = [], saved = [], other = [];
    for (let c = 0; c < N; c++) {
        const base = c * 6, len = LEN[c], who = st.claimed[c];
        const m = st.me[c] / len, o = st.opp[c] / len;
        const t = run[c] >= 0 ? run[c] / len : m;
        if (who === 0) push(base, 1);
        else if (who === 1) push(base + 1, 1);
        else {
            push(base + 2, m);
            if (run[c] >= 0) {
                push(base + 3, t - m);
                if (run[c] >= len) top++;
            }
            push(base + 4, t);
            push(base + 5, o);
            if ((run[c] >= 0 ? run[c] : st.me[c]) < len && (run[c] >= 0 || n < MAX_RUNNERS)) mask |= 1 << c;
        }
        now.push(who === 0 ? 1 : who === 1 ? 0 : t);
        saved.push(who === 0 ? 1 : who === 1 ? 0 : m);
        other.push(who === 1 ? 1 : who === 0 ? 0 : o);
    }
    push(66, st.mine / 3);
    push(67, st.theirs / 3);
    push(68, st.mine + top >= COLUMNS_TO_WIN ? 1 : 0);
    push(69, top / 3);
    push(70 + n, 1);
    push(74, bust(mask));
    push(75, best3(now));
    push(76, best3(saved));
    push(77, best3(other));
    push(78, st.theirs >= 2 ? 1 : 0);
    push(79, st.mine >= 2 ? 1 : 0);
    return list;
}

// 今の重みでの勝つ見込み
function value(st, run, n) {
    const { w1, b1, w2, b2 } = load();
    const hidden = Float64Array.from(b1);
    for (const [i, v] of features(st, run, n)) {
        for (let j = 0, base = i * HIDDEN; j < HIDDEN; j++) hidden[j] += w1[base + j] * v;
    }
    let sum = b2;
    for (let j = 0; j < HIDDEN; j++) sum += w2[j] / (1 + Math.exp(-hidden[j]));
    return 1 / (1 + Math.exp(-sum));
}

// 列 c を1マス進めた [ランナー, 本数]。進めなければ null
export function advance(st, run, n, c) {
    const pos = run[c] >= 0 ? run[c] : st.me[c];
    if (st.claimed[c] >= 0 || pos >= LEN[c] || (run[c] < 0 && n >= MAX_RUNNERS)) return null;
    const next = run.slice();
    next[c] = pos + 1;
    return [next, run[c] < 0 ? n + 1 : n];
}

// 進めたあとの値打ち（止めれば勝てるなら1）
const after = (st, moved, evaluate) => (st.mine + tops(moved[0]) >= COLUMNS_TO_WIN ? 1 : evaluate(st, moved[0], moved[1]));

// run まで進んで止めたあとの、相手の番の初めの局面
export function passed(st, run) {
    const claimed = st.claimed.map(w => (w < 0 ? -1 : 1 - w));
    const me = st.opp.slice(), opp = st.me.slice();
    let gained = 0;
    run.forEach((pos, c) => {
        if (pos < 0) return;
        opp[c] = pos;
        if (pos >= LEN[c]) {
            claimed[c] = 1;
            me[c] = 0;
            gained++;
        }
    });
    return { me, opp, claimed, mine: st.theirs, theirs: st.mine + gained };
}

// もう1回振る場合の、勝つ見込み。evaluate は局面の見積もり
export function rollValue(st, run, n, evaluate = value) {
    const lost = 1 - evaluate(passed(st, NONE), NONE, 0);
    const cache = new Map();
    const memo = (key, make) => {
        if (!cache.has(key)) cache.set(key, make());
        return cache.get(key);
    };
    let total = 0;
    for (const d of DICE) {
        let top = null;
        for (const [x, y] of d.pairs) {
            const both = memo(x <= y ? x * 16 + y : y * 16 + x, () => {
                const first = advance(st, run, n, x);
                const second = first && advance(st, first[0], first[1], y);
                return second ? after(st, second, evaluate) : null;
            });
            const list = both !== null ? [both] : [x, y].map(c => memo(200 + c, () => {
                const one = advance(st, run, n, c);
                return one ? after(st, one, evaluate) : null;
            }));
            for (const v of list) if (v !== null && (top === null || v > top)) top = v;
        }
        total += d.w * (top ?? lost);
    }
    return total / 1296;
}

function stateOf(game, seat) {
    const others = game.players.filter(p => p.id !== seat);
    const st = {
        me: COLUMNS.map(c => game.players[seat].progress[c]),
        opp: COLUMNS.map(c => Math.max(...others.map(p => p.progress[c]))),
        claimed: COLUMNS.map(c => (game.claimed[c] === null ? -1 : game.claimed[c] === seat ? 0 : 1)),
        mine: game.claimedCount(seat),
        theirs: Math.max(...others.map(p => game.claimedCount(p.id)))
    };
    const run = COLUMNS.map(c => game.runners[c] ?? -1);
    return { st, run, n: Object.keys(game.runners).length };
}

// 通る進め方（{ pair, sums }）のうち、いちばんよいもの
export function netMove(game, seat) {
    const { st, run, n } = stateOf(game, seat);
    let best = null;
    for (const option of game.legalMoves()) {
        let moved = [run, n];
        for (const sum of option.sums) moved = advance(st, moved[0], moved[1], sum - 2);
        const v = after(st, moved, value);
        if (!best || v > best.v) best = { option, v };
    }
    return best?.option ?? null;
}

// もう1回振る方がよいか
export function netContinue(game, seat) {
    const { st, run, n } = stateOf(game, seat);
    return rollValue(st, run, n) > 1 - value(passed(st, run), NONE, 0);
}
