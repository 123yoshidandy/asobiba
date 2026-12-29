/**
 * CPU の手を決める（DOM に依存しない）
 * - ドット&ボックスには隠す情報がないので、盤の状態をそのまま読む
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - やさしい：ほぼでたらめ。取れる四角は 90% で取り、ほかは、15% だけ「ふつう」と同じ選び方、残りは通る線からでたらめに引く
 * - ふつう：取れる四角はすべて取る。取れるものがなければ、3 辺目を作らない線（相手に四角を渡さない線）からでたらめに引く。
 *   どれを引いても渡してしまう（安全な線がない）ときは、相手に取られる数がいちばん少ない線を引く
 * - つよい：チェーン・ループの犠牲まで考える。残りの線が少なくなったら、終局まで読み切る（手番を握るために、
 *   チェーンの最後の2つ・ループの最後の4つを、取らずに渡す手も含める）。
 *   それより前は、安全な線のそれぞれを「ふつう」同士の試し打ちで比べて選ぶ（チェーンの数の偶奇を、成績で見る）
 *   読む量は、局面の数（MAX_NODES）と試し打ちの回数（PLAYOUTS）で打ち切る。時計は使わないので、同じ局面からは同じ手になる
 * - 2人と4人のときは、自分と「それ以外の全員」の2者に見立てて読む（手番は実際の席の順に回る）。
 *   3人のときの終盤の読みは、各自が自分の四角を増やすように打つと見立てる（渡した四角は次の人に行き、自分に戻るとは限らない）
 *
 * 三角・六角の盤（state.shape）も同じ考え方。マス1つの辺の数（need）が違うだけで、「取れる」は残り1辺、「3 辺目」は残り2辺の
 *   マスに当たる（下の説明の「四角」「3 辺目」は、そう読み替える）
 *
 * 逆ルール（state.misere。四角が最も少ない人の勝ち）：四角は取りたくないので、選び方を変える
 * - やさしい：取れる四角は 90% で取らずに、ほかの線を引く。ほかは上と同じ（15% だけ「ふつう」の選び方、残りはでたらめ）
 * - ふつう：3 辺目を作らず、取れる四角も取らない線（安全な線。なければすべての線）のそれぞれを、そのあと「取らない」
 *   打ち方同士の試し打ち（150回）で比べ、自分の四角が少なくなる線を選ぶ
 * - つよい：残りの線が少なくなったら（MISERE_SEARCH_EDGES）、すべての線を試して終局まで読み切る（取る・取らない・渡すの全部。
 *   ふつうの読みと違い、候補を絞らない。逆ルールは「渡す」手で手番を変えることがあり、絞ると弱くなる）。それより前は、
 *   「ふつう」と同じ選び方を、試し打ちの回数を増やして（1500回）行う
 */

import { applyAction, legalActions, capturingEdges, capturableBoxes, hasCapture, gives, completes, geometryOf } from './rules.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'easy', take: 0.9, sensible: 0.15 },
    // slip：取れる四角がないとき、3辺目の見落としで、でたらめに線を引く割合
    normal: { kind: 'normal', slip: 0.2 },
    strong: { kind: 'strong' },
    random: { kind: 'random' } // 通る線からでたらめに選ぶ（強さを測る比較用）
};

// 画面で選ぶ強さ
export { CPU_LEVELS };

// 旧い強さの id（hard・expert など）を今の id に読み替える（保存した設定や部屋の設定を読むときに通す）
export const normalizeLevel = createNormalizeLevel();

// つよいが、終局まで読み切ろうとする、残りの線の数の上限と、読む局面の数の上限
export const SEARCH_EDGES = 27;
// 逆ルールは、取らずに残す手も試すので、読み切る線の数を少なくしてある
export const MISERE_SEARCH_EDGES = 18;
// 逆ルールの試し打ちの回数（つよい・ふつう）
export const MISERE_PLAYOUTS = 1500;
export const MISERE_NORMAL_PLAYOUTS = 150;
export const MAX_NODES = 300000;
// 序盤の試し打ちの回数（候補の線ぜんぶで）と、試し打ちを使う、残りの線の数の上限（広い盤の最初は、候補が多く、試し打ちでは差が出ない）
export const PLAYOUTS = 1500;
export const SAMPLE_EDGES = 40;

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current].isCPU;

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const pick = (random, list) => list[Math.floor(random() * list.length)];

// ---- ふつうの選び方 ----

// 取れる四角を完成させる線。2つ同時に取れる線を先にする
function bestCapture(state) {
    const caps = capturingEdges(state);
    if (!caps.length) return null;
    return caps.reduce((best, e) => (completes(state, e).length > completes(state, best).length ? e : best), caps[0]);
}

// 線 e を引いたあと、次の人が取れるだけ取ったときの、取られる四角の数
function grabCount(state, e) {
    let s = applyAction(state, { type: 'line', e });
    const seat = s.current;
    if (seat === state.current) return 0; // 自分で完成させた（引いてすぐ取れた）
    const before = s.scores[seat];
    while (!s.result && s.current === seat && hasCapture(s)) s = applyAction(s, { type: 'line', e: bestCapture(s) });
    return s.scores[seat] - before;
}

// 取れる四角がないときの選び方：安全な線からでたらめに。なければ、取られる数がいちばん少ない線
function carefulPick(state, random) {
    const all = legalActions(state).map(a => a.e);
    const safe = all.filter(e => gives(state, e) === 0);
    if (safe.length) return pick(random, safe);
    let best = [];
    let bestN = Infinity;
    for (const e of all) {
        const n = grabCount(state, e);
        if (n < bestN) {
            best = [e];
            bestN = n;
        } else if (n === bestN) best.push(e);
    }
    return pick(random, best);
}

function normalPick(state, random) {
    return bestCapture(state) ?? carefulPick(state, random);
}

function easyPick(state, random, profile) {
    const capture = bestCapture(state);
    if (capture !== null && random() < profile.take) return capture;
    if (random() < profile.sensible) return carefulPick(state, random);
    return pick(random, legalActions(state)).e;
}

// ---- 逆ルールの選び方（四角は少ない方がよい） ----

// 引くと四角が完成する線（取れる四角を完成させる線）か
const takes = (state, e) => completes(state, e).length > 0;

// 取れる四角を取らず、3 辺目も作らない線
const quietEdges = (state) => legalActions(state).map(a => a.e).filter(e => !takes(state, e) && gives(state, e) === 0);

// 取らずに済む線があるなら、安全な線からでたらめに。なければ、いま取る四角が少なく、相手に渡す四角が多い線（相手に取らせる）
function misereCarefulPick(state, random) {
    const quiet = quietEdges(state);
    if (quiet.length) return pick(random, quiet);
    let best = [];
    let top = -Infinity;
    for (const { e } of legalActions(state)) {
        const value = -gives(state, e) - 3 * completes(state, e).length;
        if (value > top) {
            top = value;
            best = [e];
        } else if (value === top) best.push(e);
    }
    return pick(random, best);
}

function misereEasyPick(state, random, profile) {
    if (capturableBoxes(state).length && random() < profile.take) {
        const leave = legalActions(state).map(a => a.e).filter(e => !takes(state, e));
        if (leave.length) return pick(random, leave);
    }
    if (random() < profile.sensible) return misereCarefulPick(state, random);
    return pick(random, legalActions(state)).e;
}

// ---- つよいの読み ----

const BUDGET = Symbol('budget');

// 手番の人にとっての「これから先の四角の差（自分が取る数 − それ以外が取る数）」を、最善の手で数える（負けない読み）
// 速くするため、線を引く・戻すを同じ配列の上で行う。局面の見分けは、読み始めに残っていた線の有無のビット（整数）でする
// （読み切るのは残り27本以下なので、重ならない。それより多い盤は試し打ちだけに使い、見分けは使わない）
class Searcher {
    constructor(state, maxNodes) {
        this.g = geometryOf(state);
        this.full = this.g.need - 1;   // 残り1辺（取れる）の辺の数
        this.two = this.g.need - 2;    // 引くと取れる形になる辺の数
        this.misere = state.misere === true;
        this.players = state.players;
        this.drawn = Uint8Array.from(state.edges, o => (o >= 0 ? 1 : 0));
        this.sides = Uint8Array.from(state.sides);
        this.left = this.drawn.reduce((n, d) => n + (d ? 0 : 1), 0);
        this.bit = new Int32Array(this.drawn.length); // 線ごとのビット
        let next = 0;
        this.drawn.forEach((d, e) => { if (!d) this.bit[e] = 1 << next++; });
        this.mask = 0;
        // 試し打ちで何度もたどるので、線の隣のマス（2つ目がなければ -1）と、候補の置き場を先に作っておく
        this.box0 = Int16Array.from(this.g.edgeBoxes, boxes => boxes[0]);
        this.box1 = Int16Array.from(this.g.edgeBoxes, boxes => boxes[1] ?? -1);
        this.safeList = new Int16Array(this.drawn.length);
        this.lowList = new Int16Array(this.drawn.length);
        this.memo = new Map();
        this.nodes = 0;
        this.maxNodes = maxNodes;
    }

    draw(e) {
        this.drawn[e] = 1;
        this.mask ^= this.bit[e];
        this.left--;
        this.sides[this.box0[e]]++;
        if (this.box1[e] >= 0) this.sides[this.box1[e]]++;
    }

    undo(e) {
        this.drawn[e] = 0;
        this.mask ^= this.bit[e];
        this.left++;
        this.sides[this.box0[e]]--;
        if (this.box1[e] >= 0) this.sides[this.box1[e]]--;
    }

    // 引くと四角が完成する線の数（e を引く前に数える）
    gain(e) {
        const b = this.box1[e];
        return (this.sides[this.box0[e]] === this.full ? 1 : 0) + (b >= 0 && this.sides[b] === this.full ? 1 : 0);
    }

    // 今の局面の、取れる四角を完成させる線
    captures() {
        const out = [];
        const { boxEdges } = this.g;
        for (let b = 0; b < this.sides.length; b++) {
            if (this.sides[b] !== this.full) continue;
            for (const e of boxEdges[b]) if (!this.drawn[e] && !out.includes(e)) out.push(e);
        }
        return out;
    }

    // 取らずに残す手：取れるマス X の隣のマス Y（残り 2 辺）の、X に面していない方の線を引く（Y が 3 辺目になり、
    // X と Y を相手が 1 本で取れる「2つの渡し」になる。ループの最後の 4 つも、真ん中の線で 2 つずつに分けられる）
    declines() {
        const out = [];
        const { boxEdges, edgeBoxes } = this.g;
        for (let x = 0; x < this.sides.length; x++) {
            if (this.sides[x] !== this.full) continue;
            const m = boxEdges[x].find(e => !this.drawn[e]);
            for (const y of edgeBoxes[m]) {
                if (y === x || this.sides[y] !== this.two) continue;
                const q = boxEdges[y].find(e => !this.drawn[e] && e !== m);
                if (q !== undefined && !out.includes(q)) out.push(q);
            }
        }
        return out;
    }

    // 取れる四角がないときの候補：3 辺目を作らない線。なければ、すべての線
    quiet() {
        const all = [];
        const safe = [];
        const { edgeBoxes } = this.g;
        for (let e = 0; e < this.drawn.length; e++) {
            if (this.drawn[e]) continue;
            all.push(e);
            if (!edgeBoxes[e].some(b => this.sides[b] === this.two)) safe.push(e);
        }
        return safe.length ? safe : all;
    }

    // 逆ルールの、cur の手番での候補の手と値打ち。値打ちは「自分が取る数 − それ以外が取る数」の符号を逆にしたもの
    // （四角は少ない方がよい）。取る手・取らずに渡す手・安全な線のすべてを試す。1本引いて四角が完成したら、同じ人が続けて引く
    misereOptions(cur) {
        const out = [];
        const next = (cur + 1) % this.players;
        const candidates = [];
        for (let e = 0; e < this.drawn.length; e++) if (!this.drawn[e]) candidates.push(e);
        for (const e of candidates) {
            const gain = this.gain(e);
            this.draw(e);
            out.push({ e, v: -gain + (this.left === 0 ? 0 : gain > 0 ? this.value(cur) : -this.value(next)) });
            this.undo(e);
        }
        return out;
    }

    // cur の手番での、候補の手と値打ち [{ e, v }]
    options(cur) {
        if (this.misere) return this.misereOptions(cur);
        const out = [];
        const next = (cur + 1) % this.players;
        const caps = this.captures();
        if (caps.length) {
            for (const e of caps) {
                const gain = this.gain(e);
                this.draw(e);
                out.push({ e, v: gain + (this.left === 0 ? 0 : this.value(cur)) }); // 取ったら、同じ人が続けて引く
                this.undo(e);
            }
            for (const e of this.declines()) {
                this.draw(e);
                out.push({ e, v: -this.value(next) });
                this.undo(e);
            }
            return out;
        }
        for (const e of this.quiet()) {
            this.draw(e);
            out.push({ e, v: this.left === 0 ? 0 : -this.value(next) });
            this.undo(e);
        }
        return out;
    }

    // 試し打ち：cur の手番から最後まで「ふつう」のように打ち（取れる四角はすべて取る・安全な線からでたらめに・
    // なければ 3 辺目の数が少ない線）、me の四角の数 −（ほかの人の平均）を返す。盤は元に戻す
    playout(me, cur, random) {
        const n = this.players;
        const score = new Array(n).fill(0);
        const log = [];
        const { edgeBoxes } = this.g;
        let c = cur;
        while (this.left > 0) {
            const caps = this.captures();
            let e;
            if (caps.length) {
                e = caps.find(x => this.gain(x) === 2) ?? caps[0];
                score[c] += this.gain(e);
                this.draw(e);
                log.push(e);
                continue;
            }
            const safe = [];
            let low = [];
            let lowest = 9;
            for (let x = 0; x < this.drawn.length; x++) {
                if (this.drawn[x]) continue;
                let g = 0;
                for (const b of edgeBoxes[x]) if (this.sides[b] === this.two) g++;
                if (g === 0) safe.push(x);
                else if (g < lowest) {
                    lowest = g;
                    low = [x];
                } else if (g === lowest) low.push(x);
            }
            const list = safe.length ? safe : low;
            e = list[Math.floor(random() * list.length)];
            this.draw(e);
            log.push(e);
            c = (c + 1) % n;
        }
        for (let i = log.length - 1; i >= 0; i--) this.undo(log[i]);
        const others = score.reduce((sum, v, i) => (i === me ? sum : sum + v), 0) / (n - 1);
        return score[me] - others;
    }

    // 逆ルールの試し打ち：cur の手番から最後まで、取らず・3 辺目も作らない線からでたらめに打ち（なければ、いま取る四角が少なく、
    // 相手に渡す四角が少ない線）、me の「ほかの人の平均 − me の四角の数」（大きいほどよい）を返す。盤は元に戻す
    misereRollout(me, cur, random) {
        const n = this.players;
        const score = new Array(n).fill(0);
        const log = [];
        const { drawn, sides, box0, box1, safeList, lowList, full, two } = this;
        const length = drawn.length;
        let c = cur;
        while (this.left > 0) {
            let safes = 0;
            let lows = 0;
            let lowest = Infinity;
            for (let x = 0; x < length; x++) {
                if (drawn[x]) continue;
                const a = sides[box0[x]];
                let cost = a === full ? 3 : a === two ? 1 : 0;
                const y = box1[x];
                if (y >= 0) {
                    const b = sides[y];
                    cost += b === full ? 3 : b === two ? 1 : 0;
                }
                if (cost === 0) safeList[safes++] = x;
                if (cost < lowest) {
                    lowest = cost;
                    lowList[0] = x;
                    lows = 1;
                } else if (cost === lowest) lowList[lows++] = x;
            }
            const e = safes ? safeList[Math.floor(random() * safes)] : lowList[Math.floor(random() * lows)];
            const gain = this.gain(e);
            score[c] += gain;
            this.draw(e);
            log.push(e);
            if (gain === 0) c = (c + 1) % n;
        }
        for (let i = log.length - 1; i >= 0; i--) this.undo(log[i]);
        const others = score.reduce((sum, v, i) => (i === me ? sum : sum + v), 0) / (n - 1);
        return others - score[me];
    }

    // ---- 3人以上の読み：各自が自分の四角を増やすように打つ ----
    // 値打ちは、これから先に席ごとが取る四角の数を、7ビットずつ1つの整数に詰めたもの

    // cur の手番での、候補の手と、詰めた値 [{ e, p }]
    optionsMany(cur) {
        const out = [];
        const next = (cur + 1) % this.players;
        const caps = this.captures();
        if (caps.length) {
            for (const e of caps) {
                const gain = this.gain(e);
                this.draw(e);
                out.push({ e, p: (gain << (7 * cur)) + (this.left === 0 ? 0 : this.valueMany(cur)) });
                this.undo(e);
            }
            for (const e of (this.declines())) {
                this.draw(e);
                out.push({ e, p: this.valueMany(next) });
                this.undo(e);
            }
            return out;
        }
        for (const e of this.quiet()) {
            this.draw(e);
            out.push({ e, p: this.left === 0 ? 0 : this.valueMany(next) });
            this.undo(e);
        }
        return out;
    }

    // 詰めた値の、cur にとってのよさ（自分の数 × 人数 − 全員の数）
    share(p, cur) {
        let total = 0;
        for (let i = 0; i < this.players; i++) total += (p >> (7 * i)) & 127;
        return ((p >> (7 * cur)) & 127) * this.players - total;
    }

    valueMany(cur) {
        if (this.left === 0) return 0;
        const key = this.mask * 8 + cur;
        const known = this.memo.get(key);
        if (known !== undefined) return known;
        if (++this.nodes > this.maxNodes) throw BUDGET;
        let best = 0;
        let top = -Infinity;
        for (const { p } of this.optionsMany(cur)) {
            const v = this.share(p, cur);
            if (v > top) {
                top = v;
                best = p;
            }
        }
        this.memo.set(key, best);
        return best;
    }

    value(cur) {
        if (this.left === 0) return 0;
        const key = this.mask * 8 + cur;
        const known = this.memo.get(key);
        if (known !== undefined) return known;
        if (++this.nodes > this.maxNodes) throw BUDGET;
        let best = -Infinity;
        for (const { v } of this.options(cur)) if (v > best) best = v;
        this.memo.set(key, best);
        return best;
    }
}

// 読み切れたら最善の線（同じ値打ちなら random でばらす）。局面が多すぎたら null
function strongSearch(state, random, maxNodes = MAX_NODES, many = false) {
    try {
        const searcher = new Searcher(state, maxNodes);
        const options = many
            ? searcher.optionsMany(state.current).map(o => ({ e: o.e, v: searcher.share(o.p, state.current) }))
            : searcher.options(state.current);
        if (!options.length) return null;
        const top = Math.max(...options.map(o => o.v));
        const bests = options.filter(o => o.v === top).map(o => o.e);
        return random ? pick(random, bests) : bests[0];
    } catch (error) {
        if (error === BUDGET) return null;
        throw error;
    }
}

// 序盤の選び方：取れる四角があれば取る。なければ、安全な線のそれぞれについて、そのあと「ふつう」同士で最後まで
// 何度か打って（試し打ち）、自分の四角の差がいちばん良かった線を選ぶ。チェーンの数の偶奇（誰が先に開けるか）が、
// 試し打ちの成績に出る
function sampledPick(state, random, playouts = PLAYOUTS) {
    const capture = bestCapture(state);
    if (capture !== null) return capture;
    if (playouts <= 0) return carefulPick(state, random);
    const all = legalActions(state).map(a => a.e);
    const safe = all.filter(e => gives(state, e) === 0);
    const candidates = safe.length ? safe : all;
    if (candidates.length === 1) return candidates[0];
    const me = state.current;
    const next = (me + 1) % state.players;
    const each = Math.max(2, Math.floor(playouts / candidates.length));
    const board = new Searcher(state, 0);
    let bests = [];
    let top = -Infinity;
    for (const e of candidates) {
        board.draw(e);
        let total = 0;
        for (let k = 0; k < each; k++) total += board.playout(me, next, random);
        board.undo(e);
        if (total > top) {
            top = total;
            bests = [e];
        } else if (total === top) bests.push(e);
    }
    return pick(random, bests);
}

// 逆ルールの、序盤の選び方：候補の線のそれぞれについて、そのあと「取らない」打ち方同士で最後まで何度か打って（試し打ち）、
// 自分の四角が少なくなった線を選ぶ。safeOnly なら、安全な線だけを候補にする（なければ、すべての線）
function misereSampledPick(state, random, playouts, safeOnly) {
    const all = legalActions(state).map(a => a.e);
    const safe = quietEdges(state);
    const candidates = safeOnly && safe.length ? safe : all;
    if (candidates.length === 1) return candidates[0];
    const me = state.current;
    const board = new Searcher(state, 0);
    const each = Math.max(2, Math.floor(playouts / candidates.length));
    let bests = [];
    let top = -Infinity;
    for (const e of candidates) {
        const gain = board.gain(e);
        board.draw(e);
        const next = gain > 0 ? me : (me + 1) % state.players;
        let total = -gain * each;
        for (let k = 0; k < each; k++) total += board.misereRollout(me, next, random);
        board.undo(e);
        if (total > top) {
            top = total;
            bests = [e];
        } else if (total === top) bests.push(e);
    }
    return pick(random, bests);
}

function strongPickMisere(state, random) {
    const undrawn = state.edges.length - state.drawn;
    if (undrawn <= MISERE_SEARCH_EDGES) {
        const e = strongSearch(state, random);
        if (e !== null) return e;
    }
    return misereSampledPick(state, random, MISERE_PLAYOUTS, true);
}

function strongPick(state, random) {
    const undrawn = state.edges.length - state.drawn;
    if (undrawn <= SEARCH_EDGES) {
        const e = strongSearch(state, random, MAX_NODES, state.players === 3);
        if (e !== null) return e;
    }
    return undrawn <= SAMPLE_EDGES ? sampledPick(state, random) : normalPick(state, random);
}

// ---- 入口 ----

function choose(state, profile, random) {
    if (state.misere) {
        switch (profile.kind) {
            case 'easy': return misereEasyPick(state, random, profile);
            case 'strong': return strongPickMisere(state, random);
            case 'random': return pick(random, legalActions(state)).e;
            default: return misereSampledPick(state, random, MISERE_NORMAL_PLAYOUTS, true);
        }
    }
    switch (profile.kind) {
        case 'easy': return easyPick(state, random, profile);
        case 'strong': return strongPick(state, random);
        case 'random': return pick(random, legalActions(state)).e;
        default: {
            // 見落とし。取れる四角は必ず取る（つよいの試し打ちは normalPick を使うので、影響しない）
            if (profile.slip && !capturingEdges(state).length && random() < profile.slip) return pick(random, legalActions(state)).e;
            return normalPick(state, random);
        }
    }
}

// seat の手を1本決めて打つ。打てたら true。例外が出ても、通る線のどれかで必ず進める
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || game.current !== seat) return false;
    let e = null;
    try {
        e = choose(game.state, profile, cpuRandom(game, seat));
    } catch (error) {
        console.error(error);
    }
    if (e !== null && game.applyCommand(seat, { type: 'line', e })) return true;
    const first = game.legalActions()[0];
    return first ? game.applyCommand(seat, { type: 'line', e: first.e }) : false;
}

// ヒント：seat の番なら、おすすめの線（操作）。CPU の強さには関係なく、「つよい」と同じ読みで、揺れなしに選ぶ。状態は変えない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    const random = cpuRandom(game, seat);
    const state = game.state;
    const undrawn = state.edges.length - state.drawn;
    const limit = state.misere ? MISERE_SEARCH_EDGES : SEARCH_EDGES;
    let e = undrawn <= limit ? strongSearch(state, null) : null;
    e ??= state.misere ? misereSampledPick(state, random, MISERE_PLAYOUTS, true) : normalPick(state, random);
    return { type: 'line', e };
}
