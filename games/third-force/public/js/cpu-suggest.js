/**
 * ヒント（戦術の直し方を1つ勧める）と「試す」
 * advise(tactic, opponent)：1か所だけ変えた候補（行を足す・順番を動かす・消す・条件の数字を隣へ・兵器の動き）を
 *   1戦でふるい、上位8つを6戦で比べ、残った1つを別の10戦で直す前と比べる。勝ちが増えたときだけ勧める
 *   勝ち抜きの本番の3戦のシードは使わない（本番の答えを先に調べないため）。同じ戦術と相手なら、いつも同じ勧めになる
 * trial(tactic, opponent, n)：相手と n 回戦わせた勝ち負け（席は交互にする）
 * どちらも重いので、画面からは Web Worker（hint-worker.js）で回す
 */

import { runBattle } from './battle.js';
import {
    MAX_RULES, MONEY_MAX, COUNT_MAX, LIFE_STEP, LIFE_MIN, LIFE_MAX, TIME_PICK_MAX, CHANCE_STEP, THREAT_DISTS, WAITS,
    ADVANCES, KEEP_DISTS, LOW_LIFES, normalizeTactic
} from './rules.js';
import { ARM_TYPES } from './arms.js';
import { armName, condText, lineText, ADVANCE_NAMES } from './rules-text.js';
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
        else result.losses++;
        result.diff += battle.sides[side].life - battle.sides[1 - side].life;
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
 * 1か所だけ変えた候補の列 [{ kind: 'add'|'move'|'del'|'num'|'arm', tactic, text, detail, line?, arm? }]
 * line は直したあとの行の位置、arm は直した兵種（印を付ける）。兵器の強化は変えない
 * condition（しばりの条件）があれば、守れる候補だけにする
 */
export function candidates(tactic, condition = null) {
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

/**
 * 1戦ごとに { done, total } を返しながら探す。返り値は
 *   { status: 'blocked' }（今の戦術がしばりの条件を破っている）・{ status: 'none', games }（勝ちが増える直し方がない）・
 *   { status: 'found', change, before: { wins, losses, draws }, after, games }
 * こちらは、本番と同じ左の席で戦う
 */
export function* advise(tactic, opponent, condition = null) {
    const base = normalizeTactic(tactic);
    if (condition && violations(condition, base).length > 0) return { status: 'blocked' };
    const list = candidates(base, condition);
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

    const first = score(yield* play(base, HINT_SEEDS.search[0]));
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
        for (const seed of HINT_SEEDS.search.slice(1)) sum += score(yield* play(c.tactic, seed));
        if (sum > baseSum && (!best || sum > best.sum)) best = { c, sum };
    }
    if (!best) return { status: 'none', games };

    const before = { wins: 0, losses: 0, draws: 0 };
    const after = { wins: 0, losses: 0, draws: 0 };
    const count = (tally, r) => { tally[r.winner === 0 ? 'wins' : r.winner === null ? 'draws' : 'losses']++; };
    for (const seed of HINT_SEEDS.check) {
        count(before, yield* play(base, seed));
        count(after, yield* play(best.c.tactic, seed));
    }
    const points = (t) => t.wins + t.draws / 2;
    if (points(after) <= points(before)) return { status: 'none', games };
    return { status: 'found', change: best.c, before, after, games };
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
