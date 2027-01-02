/**
 * ヒント（戦術の直し方を1つ勧める）と「試す」
 * advise(tactic, opponent)：1か所だけ変えた候補（行を足す・順番を動かす・消す・条件の数字を隣へ・出す兵種・出す高さ・編成・兵器の動き）を
 *   1戦でふるい、上位8つを6戦で比べ、残った1つを別の10戦で直す前と比べる。勝ちが増えたときだけ勧める
 * advisePair(tactic, opponent)：1か所で見つからないときに、2か所を組にした直しを探す（遊ぶ人が選んだときだけ）
 *   勝ち抜きの本番の3戦のシードは使わない（本番の答えを先に調べないため）。同じ戦術と相手なら、いつも同じ勧めになる
 * trial(tactic, opponent, n)：相手と n 回戦わせた勝ち負け（席は交互にする）
 * どちらも重いので、画面からは Web Worker（hint-worker.js）で回す
 */

import { runBattle } from './battle.js';
import {
    MAX_RULES, MONEY_MAX, COUNT_MAX, LIFE_STEP, LIFE_MIN, LIFE_MAX, TIME_PICK_MAX, CHANCE_STEP, THREAT_DISTS, WAITS,
    POSITIONS, ADVANCES, KEEP_DISTS, LOW_LIFES, lineHasThreat, normalizeTactic
} from './rules.js';
import { ARMS, ARM_TYPES, costOf } from './arms.js';
import { armName, unitName, condText, lineText, ADVANCE_NAMES, POSITION_NAMES, FORMATION_NAMES } from './rules-text.js';
import { violations } from './challenges.js';

const line = (when, act) => ({ on: true, when, act, wait: 0 });
const threat = (cls, dist, unless) => ({ k: 'threat', cls, dist, unless });
const spawn = (unit, at) => ({ k: 'spawn', unit, at });

// 雛形（よく効く行の型）
export const TEMPLATES = [
    line([threat('air', 50, ['missile'])], spawn('missile', 'target')),
    line([threat('air', 100, ['missile'])], spawn('missile', 'target')),
    line([threat('air', 75, ['fighter'])], spawn('fighter', 'target')),
    line([threat('ground', 50, ['tank'])], spawn('tank', 'target')),
    line([threat('ground', 100, ['tank'])], spawn('tank', 'target')),
    line([threat('ground', 100, ['rocket'])], spawn('rocket', 'target')),
    line([threat('ground', 50, ['attacker'])], spawn('attacker', 'target')),
    line([threat('all', 25, ['cannon'])], spawn('cannon', 'target')),
    line([{ k: 'money', op: 'lt', n: 2000 }], { k: 'save' }),
    line([{ k: 'money', op: 'lt', n: 4000 }], { k: 'save' }),
    line([{ k: 'chance', n: 20 }], spawn('infantry', 'random')),
    line([{ k: 'money', op: 'ge', n: 6000 }], spawn('infantry', 'weakest')),
    line([{ k: 'money', op: 'ge', n: 8000 }], spawn('bomber', 'weakest')),
    line([{ k: 'money', op: 'ge', n: 5000 }], spawn('rocket', 'weakest')),
    line([{ k: 'count', who: 'own', cls: 'tank', op: 'le', n: 2 }], spawn('tank', 'middle')),
    line([{ k: 'count', who: 'enemy', cls: 'air', op: 'ge', n: 3 }], spawn('missile', 'weakest')),
    line([{ k: 'time', op: 'ge', n: 60 }], spawn('infantry', 'random')),
    line([{ k: 'life', who: 'diff', op: 'le', n: -200 }], spawn('infantry', 'weakest')),
    line([{ k: 'chance', n: 10 }], spawn('cannon', 'random')),
    line([{ k: 'life', who: 'diff', op: 'ge', n: 200 }], { k: 'save' })
];

// 1つの戦術を、席を交互にして seeds の数だけ戦わせる
export function trial(tactic, opponent, seeds = 10) {
    const list = Array.isArray(seeds) ? seeds : Array.from({ length: seeds }, (_, i) => i + 1);
    const result = { wins: 0, losses: 0, draws: 0, diff: 0, games: list.length };
    list.forEach((seed, i) => {
        const side = i % 2;
        const tactics = side === 0 ? [tactic, opponent] : [opponent, tactic];
        const battle = runBattle({ seed, tactics });
        if (battle.winner === side) result.wins++;
        else if (battle.winner === null) result.draws++;
        else {
            result.losses++;
            result.lost ??= { seed, side }; // 最初に負けた戦い。画面で見られる
        }
        // 画面の体力と同じく、0 より下は 0 にして差を取る
        result.diff += Math.max(0, battle.sides[side].life) - Math.max(0, battle.sides[1 - side].life);
    });
    return result;
}

// ---------- 直し方の候補 ----------

const neighbors = (list, v) => { const i = list.indexOf(v); return i < 0 ? [] : [list[i - 1], list[i + 1]].filter((x) => x !== undefined); };
const KEEP_CHOICES = ['none', 'ground', 'air', 'antiAir'];
const MONEY_MOVE = 1000;
const TIME_MOVE = 10;
const CHANCE_MOVE = 10;

// 条件の数字を、隣の値にしたもの（エディタで選べる範囲だけ）
function nearConds(c) {
    const step = (d, min, max) => [c.n - d, c.n + d].filter((n) => n >= min && n <= max).map((n) => ({ ...c, n }));
    switch (c.k) {
        case 'money': return step(MONEY_MOVE, 0, MONEY_MAX);
        case 'time': return step(TIME_MOVE, 0, Math.max(TIME_PICK_MAX, c.n));
        case 'chance': return step(CHANCE_MOVE, CHANCE_STEP, 100 - CHANCE_STEP);
        case 'count': return step(1, 0, COUNT_MAX);
        case 'life': return step(LIFE_STEP, LIFE_MIN, LIFE_MAX);
        case 'threat': return neighbors(THREAT_DISTS, c.dist).map((dist) => ({ ...c, dist }));
        default: return [];
    }
}

const waitName = (v) => (v ? `${v}秒` : 'なし');
const lowLifeName = (v) => (v ? `${v}%以下で退却` : 'なし');

/**
 * 1か所だけ変えた候補の列 [{ kind: 'add'|'move'|'del'|'num'|'unit'|'at'|'form'|'arm', tactic, text, detail, line?, arm? }]
 * line は直したあとの行の位置、arm は直した兵種（印を付ける）。兵器の強化は変えない
 * condition（しばりの条件）があれば、守れる候補だけにする
 * fired（行ごとの発動回数）を渡すと、一度も動かなかった行の兵種・高さ・編成は、安くする直しだけにする
 * （お金が足りずに止まっていた行は、安くすれば動くことがある）
 */
export function candidates(tactic, condition = null, fired = null) {
    const out = [];
    const seen = new Set([JSON.stringify(normalizeTactic(tactic))]);
    const add = (info, change) => {
        const next = structuredClone(tactic);
        change(next);
        let normal;
        try { normal = normalizeTactic(next); } catch { return; }
        const key = JSON.stringify(normal);
        if (seen.has(key) || (condition && violations(condition, normal).length > 0)) return;
        seen.add(key);
        out.push({ ...info, tactic: normal });
    };
    const rules = tactic.rules;
    if (rules.length < MAX_RULES) {
        for (const template of TEMPLATES) {
            for (const at of new Set([0, Math.floor(rules.length / 2), rules.length])) {
                add({ kind: 'add', line: at, text: `${at + 1}行目に行を足す`, detail: lineText(template) }, (t) => t.rules.splice(at, 0, structuredClone(template)));
            }
        }
    }
    rules.forEach((rule, i) => {
        if (!rule.on) return;
        const no = `${i + 1}行目`;
        for (const [to, how] of [[i - 1, '1つ上へ'], [i + 1, '1つ下へ'], [0, 'いちばん上へ']]) {
            if (to < 0 || to >= rules.length || to === i) continue;
            add({ kind: 'move', line: to, text: `${no}を${how}`, detail: lineText(rule) }, (t) => t.rules.splice(to, 0, ...t.rules.splice(i, 1)));
        }
        add({ kind: 'del', text: `${no}を消す`, detail: lineText(rule) }, (t) => t.rules.splice(i, 1));
        rule.when.forEach((cond, k) => {
            for (const value of nearConds(cond)) {
                add({ kind: 'num', line: i, text: `${no}の「${condText(cond)}」を「${condText(value)}」に`, detail: '' }, (t) => { t.rules[i].when[k] = value; });
            }
        });
        if (rule.act.k === 'save') return;
        for (const wait of neighbors(WAITS, rule.wait)) {
            add({ kind: 'num', line: i, text: `${no}の休みを「${waitName(rule.wait)}」から「${waitName(wait)}」に`, detail: lineText(rule) }, (t) => { t.rules[i].wait = wait; });
        }
    });
    // 出す兵種・出す高さ・編成
    rules.forEach((rule, i) => {
        const act = rule.act;
        if (!rule.on || act.k === 'save') return;
        const no = `${i + 1}行目`;
        const idle = Boolean(fired) && !fired[i];
        const detail = lineText(rule);
        if (act.k === 'spawn') {
            for (const unit of ARM_TYPES) {
                if (unit === act.unit || (idle && !(ARMS[unit].cost < ARMS[act.unit]?.cost))) continue;
                add({ kind: 'unit', line: i, text: `${no}の${unitName(act.unit)}を${armName(unit)}に変える`, detail }, (t) => { t.rules[i].act.unit = unit; });
            }
            if (idle) return;
            // 「対象の高さ」は、対象を決める「脅威」の条件がある行だけ
            for (const at of POSITIONS) {
                if (at === act.at || (at === 'target' && !lineHasThreat(rule))) continue;
                add({ kind: 'at', line: i, text: `${no}の出す高さを「${POSITION_NAMES[act.at]}」から「${POSITION_NAMES[at]}」に変える`, detail }, (t) => { t.rules[i].act.at = at; });
            }
            return;
        }
        const members = tactic.formations[act.i] ?? [];
        tactic.formations.forEach((other, f) => {
            if (f === act.i || (idle && !(costOf(other) < costOf(members)))) return;
            add({ kind: 'form', line: i, text: `${no}の${FORMATION_NAMES[act.i]}を${FORMATION_NAMES[f]}に変える`, detail }, (t) => { t.rules[i].act.i = f; });
        });
        for (const from of new Set(members.map((e) => e.type))) {
            const count = members.filter((e) => e.type === from).length;
            for (const to of ARM_TYPES) {
                if (to === from || (idle && !(ARMS[to].cost < ARMS[from].cost))) continue;
                add({ kind: 'form', line: i, text: `${FORMATION_NAMES[act.i]}の${ARMS[from].name}${count > 1 ? `（${count}体）` : ''}を${ARMS[to].name}に変える`, detail },
                    (t) => { for (const e of t.formations[act.i]) if (e.type === from) e.type = to; });
            }
        }
    });
    const used = new Set(rules.filter((l) => l.on).flatMap((l) => (l.act.k === 'spawn' ? (l.act.unit === 'random' ? ARM_TYPES : [l.act.unit])
        : l.act.k === 'formation' ? (tactic.formations[l.act.i] ?? []).map((e) => e.type) : [])));
    for (const unit of ARM_TYPES.filter((u) => used.has(u))) {
        const card = tactic.arms[unit];
        const arm = (what, change) => add({ kind: 'arm', arm: unit, text: `${armName(unit)}の${what}`, detail: '' }, (t) => change(t.arms[unit]));
        for (const v of ADVANCES) if (v !== card.advance) arm(`進む先を「${ADVANCE_NAMES[v]}」に`, (a) => { a.advance = v; });
        for (const v of KEEP_CHOICES) if (v !== card.keepFrom) arm(`間合いを取る相手を「${armName(v)}」に`, (a) => { a.keepFrom = v; });
        if (card.keepFrom !== 'none') for (const v of neighbors(KEEP_DISTS, card.keepDist)) arm(`間合いの距離を${v}に`, (a) => { a.keepDist = v; });
        for (const v of neighbors(LOW_LIFES, card.retreat.lowLife)) arm(`体力の退却を「${lowLifeName(v)}」に`, (a) => { a.retreat.lowLife = v; });
        // 爆撃機は撃たないので、撃てる敵がいないときの退却は選べない
        if (unit !== 'bomber') arm(`「撃てる敵なし」の退却を${card.retreat.noTarget ? 'オフ' : 'オン'}に`, (a) => { a.retreat.noTarget = !a.retreat.noTarget; });
    }
    return out;
}

// ---------- 探す ----------

// 探すシードと確かめるシードは別。勝ち抜きの本番のシード（1001〜）とも重ならない大きい数にする
const range = (from, n) => Array.from({ length: n }, (_, i) => from + i);
export const HINT_SEEDS = { search: range(3100001, 6), check: range(4100001, 10) };
export const KEEP = 8;
const BEST_SCORE = 1.5; // 1戦の点の上限（勝ち1＋体力の差 0.5）

/**
 * 1戦ごとに { done, total } を返しながら探す。返り値は
 *   { status: 'blocked' }（今の戦術がしばりの条件を破っている）・{ status: 'none', games }（勝ちが増える直し方がない）・
 *   { status: 'found', change, before: { wins, losses, draws }, after, games }
 * こちらは、本番と同じ左の席で戦う
 */
export function* advise(tactic, opponent, condition = null) {
    const base = normalizeTactic(tactic);
    if (condition && violations(condition, base).length > 0) return { status: 'blocked' };
    // 最初の1戦で動いた行を調べて、候補を絞る
    const opening = runBattle({ seed: HINT_SEEDS.search[0], tactics: [base, opponent] });
    const list = candidates(base, condition, opening.sides[0].counts);
    const games = HINT_SEEDS.check.length;
    const total = list.length + 1 + (Math.min(KEEP, list.length) + 1) * (HINT_SEEDS.search.length - 1) + games * 2;
    let done = 0;
    const play = function* (t, seed) {
        const battle = runBattle({ seed, tactics: [t, opponent] });
        yield { done: ++done, total };
        return { winner: battle.winner, diff: battle.sides[0].life - battle.sides[1].life };
    };
    // 勝ち1・分け0.5。同じ勝ち負けは、残り体力の差で比べる
    const score = (r) => (r.winner === 0 ? 1 : r.winner === null ? 0.5 : 0) + r.diff / 2000;

    const first = score({ winner: opening.winner, diff: opening.sides[0].life - opening.sides[1].life });
    yield { done: ++done, total };
    const screened = [];
    for (const c of list) {
        const s = score(yield* play(c.tactic, HINT_SEEDS.search[0]));
        screened.push({ c, one: s, gain: s - first });
    }
    screened.sort((a, b) => b.gain - a.gain); // 同じ点は、先に作った候補を残す
    let baseSum = first;
    for (const seed of HINT_SEEDS.search.slice(1)) baseSum += score(yield* play(base, seed));
    let best = null;
    for (const { c, one } of screened.slice(0, KEEP)) {
        let sum = one;
        let left = HINT_SEEDS.search.length - 1;
        const target = Math.max(baseSum, best?.sum ?? baseSum);
        for (const seed of HINT_SEEDS.search.slice(1)) {
            if (sum + left * BEST_SCORE <= target) break; // 残りを全部勝っても届かない
            sum += score(yield* play(c.tactic, seed));
            left--;
        }
        if (!left && sum > target) best = { c, sum };
    }
    const before = { wins: 0, losses: 0, draws: 0 };
    const after = { wins: 0, losses: 0, draws: 0 };
    const count = (tally, r) => { tally[r.winner === 0 ? 'wins' : r.winner === null ? 'draws' : 'losses']++; };
    // 見つからないとき：今の戦術が確かめの戦いを全勝するなら perfect を付ける（それ以上は増えないので、組の探しを勧めない）
    const none = function* () {
        while (before.wins < games && !before.losses && !before.draws) count(before, yield* play(base, HINT_SEEDS.check[before.wins]));
        return { status: 'none', games, perfect: before.wins === games };
    };
    if (!best) return yield* none();

    const points = (t) => t.wins + t.draws / 2;
    let left = games;
    for (const seed of HINT_SEEDS.check) {
        if (points(after) + left-- <= points(before)) return yield* none(); // もう上回れない
        count(before, yield* play(base, seed));
        count(after, yield* play(best.c.tactic, seed));
    }
    if (points(after) <= points(before)) return yield* none();
    return { status: 'found', change: best.c, before, after, games };
}

// 2か所の組を探すときの打ち切り（時間でなく数で決める。全部で4000戦ほど）
// first：1戦のふるいの上位から、比べ直す1か所目の数　parents：そのうち、2か所目を足す数
// budget：2か所の組を1戦ずつ試す数の上限　keep：上位の何組を、残りのシードで比べるか
export const PAIR_LIMITS = { first: 60, parents: 16, budget: 3200, keep: 32 };

// 直しの種類と対象。同じ種類ばかりが1か所目に残らないように分ける
const family = (c) => `${c.kind}:${c.arm ?? c.tactic.rules.map((r) => r.act.unit ?? r.act.k).join()}`;

/**
 * 2か所を組にした直しを探す。返り値と yield は advise と同じで、change は { kind: 'pair', tactic, changes: [1つ目, 2つ目], line, arm }
 * 選ぶのには HINT_SEEDS.search だけを使い、HINT_SEEDS.check で勝ちの数が増えたときだけ勧める
 * 片方を外しても確かめの戦いがまったく同じになるなら、その直しは働いていないので、残りの1か所だけを勧める（change は advise と同じ形）
 */
export function* advisePair(tactic, opponent, condition = null, limits = PAIR_LIMITS) {
    const base = normalizeTactic(tactic);
    if (condition && violations(condition, base).length > 0) return { status: 'blocked' };
    const [screen, ...rest] = HINT_SEEDS.search;
    const opening = runBattle({ seed: screen, tactics: [base, opponent] });
    const list = candidates(base, condition, opening.sides[0].counts);
    const games = HINT_SEEDS.check.length;
    const total = list.length + Math.min(limits.first, list.length) * 3 + limits.budget + (limits.keep + 1) * rest.length + games * 2;
    let done = 0;
    const play = function* (t, seed) {
        const battle = runBattle({ seed, tactics: [t, opponent] });
        yield { done: Math.min(++done, total), total };
        return { winner: battle.winner, diff: battle.sides[0].life - battle.sides[1].life };
    };
    const score = (r) => (r.winner === 0 ? 1 : r.winner === null ? 0.5 : 0) + r.diff / 2000;

    // 1か所目：1戦のふるいの上位と、種類ごとの先頭を、4戦で比べる
    const singles = [];
    for (const c of list) singles.push({ c, one: score(yield* play(c.tactic, screen)) });
    singles.sort((a, b) => b.one - a.one);
    const kinds = new Map();
    for (const e of singles) if (!kinds.has(family(e.c))) kinds.set(family(e.c), e);
    const pool = [...new Set([...singles.slice(0, Math.ceil(limits.first / 2)), ...kinds.values()])].slice(0, limits.first);
    for (const e of pool) {
        e.sum = e.one;
        for (const seed of rest.slice(0, 3)) e.sum += score(yield* play(e.c.tactic, seed));
    }
    const parents = pool.sort((a, b) => b.sum - a.sum).slice(0, limits.parents);

    // 2か所目：それぞれの1か所目に、候補を等しい間隔で抜き出して足す
    const seen = new Set([base, ...list.map((c) => c.tactic)].map((t) => JSON.stringify(t)));
    const each = Math.floor(limits.budget / Math.max(1, parents.length));
    const pairs = [];
    for (const { c: first } of parents) {
        const next = candidates(first.tactic, condition).filter((c) => !seen.has(JSON.stringify(c.tactic)));
        const n = Math.min(next.length, each);
        for (let i = 0; i < n; i++) {
            const second = next[Math.floor(i * next.length / n)];
            seen.add(JSON.stringify(second.tactic));
            pairs.push({ first, second, one: score(yield* play(second.tactic, screen)) });
        }
    }
    pairs.sort((a, b) => b.one - a.one);

    let baseSum = score({ winner: opening.winner, diff: opening.sides[0].life - opening.sides[1].life });
    for (const seed of rest) baseSum += score(yield* play(base, seed));
    let best = null;
    for (const pair of pairs.slice(0, limits.keep)) {
        let sum = pair.one;
        let left = rest.length;
        const target = Math.max(baseSum, best?.sum ?? baseSum);
        for (const seed of rest) {
            if (sum + left * BEST_SCORE <= target) break;
            sum += score(yield* play(pair.second.tactic, seed));
            left--;
        }
        if (!left && sum > target) best = { ...pair, sum };
    }
    if (!best) return { status: 'none', games };

    const before = { wins: 0, losses: 0, draws: 0 };
    const after = { wins: 0, losses: 0, draws: 0 };
    const count = (tally, r) => { tally[r.winner === 0 ? 'wins' : r.winner === null ? 'draws' : 'losses']++; };
    const both = [];
    for (const seed of HINT_SEEDS.check) {
        count(before, yield* play(base, seed));
        both.push(yield* play(best.second.tactic, seed));
        count(after, both.at(-1));
    }
    if (after.wins <= before.wins) return { status: 'none', games };
    for (const single of withoutOneOfPair(best, list)) {
        let same = 0;
        while (same < games) {
            const r = yield* play(single.tactic, HINT_SEEDS.check[same]);
            if (r.winner !== both[same].winner || r.diff !== both[same].diff) break;
            same++;
        }
        if (same === games) return { status: 'found', change: single, before, after, games };
    }
    const { line, arm, tactic: fixed } = best.second;
    return { status: 'found', change: { kind: 'pair', tactic: fixed, changes: [best.first, best.second], line, arm }, before, after, games };
}

// 2か所の組から片方を外した直し（1か所の候補の形）。2つ目を外すのは1つ目そのまま、1つ目を外せるのは足した行のとき
function withoutOneOfPair({ first, second }, singles) {
    if (first.kind !== 'add') return [first];
    const row = JSON.stringify(first.tactic.rules[first.line]);
    const at = second.tactic.rules.findIndex((rule) => JSON.stringify(rule) === row);
    if (at < 0) return [first];
    const rest = JSON.stringify(normalizeTactic({ ...second.tactic, rules: second.tactic.rules.filter((_, i) => i !== at) }));
    return [first, ...singles.filter((c) => JSON.stringify(c.tactic) === rest)];
}

// 勧めた時の戦術・相手・しばりの条件。どれかが変わっていたら、その勧めは入れない
export const adviceKey = (tactic, opponent, condition = null) => JSON.stringify([normalizeTactic(tactic), opponent, condition]);

// 勧めを1つだけ持つ箱。取り出せるのは1回で、勧めた時から戦術・相手・条件が変わっていなければ返す
export function createAdviceSlot() {
    let held = null;
    return {
        put(change, key) { held = { change, key }; },
        clear() { held = null; },
        take(tactic, opponent, condition = null) {
            const h = held;
            held = null;
            return h && h.key === adviceKey(tactic, opponent, condition) ? h.change : null;
        }
    };
}

// Worker が使えないとき：30ms ずつ進めて、間で画面に返す。job.cancelled なら null
export async function runSliced(steps, job, onProgress = () => {}, pause = () => new Promise((resolve) => setTimeout(resolve, 0))) {
    for (;;) {
        await pause();
        if (job.cancelled) return null;
        const until = Date.now() + 30;
        let next = steps.next();
        while (!next.done && Date.now() < until) next = steps.next();
        if (next.done) return next.value;
        onProgress(next.value);
    }
}
