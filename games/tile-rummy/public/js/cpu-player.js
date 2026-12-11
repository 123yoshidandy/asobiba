/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札・山の並びはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 1回に1つの操作を返す（組んで出す・引く）。手番のたびに手札から考え直す
 * - 手札のタイルから作れる組（ラン・グループ。ジョーカー1枚を使うものを含む）を挙げ、重ならない組の組み合わせのうち、
 *   出せるタイルがいちばん多いものを探す（探す数には上限がある）。そのあと、余ったタイルを場の組の端に足す
 * - easy（やさしい）：1つの組か1枚の足しだけを、半分ほどは見送りながら出す。最初の出しは、1つの組で30点に届くときだけ。
 *   ときどき（5%）ふつうと同じように考える
 * - normal（ふつう）：上の探し方で、出せるだけ出す。最初の出しは、30点以上になる組み合わせの中で、出せる枚数がいちばん多いもの。
 *   場の組は動かさず、足すだけ
 * - strong（つよい）：ふつうに加えて、場の組を組み替える。ランの端・長いランの途中・4枚のグループから1枚を外して使う手と、
 *   場のジョーカーを手札のタイルと入れ替えて、ジョーカーを新しい組に使う手を試す。
 *   手札のジョーカーは、上がれるとき・手札が少ないときまで取っておく（30点の重い札なので、使いどころを選ぶ）
 * - ヒントは、strong の探し方で、ジョーカーを取っておかずに出す手を勧める（選んだ強さに左右されない）
 */

import {
    COLORS, MAX_NUMBER, INITIAL_POINTS, isJoker, colorOf, numberOf, kindOf, analyzeSet, arrangeSet, checkPlay, sortTiles
} from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { name: 'easy', skip: 0.55, thinks: 0.05 },
    normal: { name: 'normal', budget: 3000 },
    strong: { name: 'strong', budget: 3000, rearrange: true, saveJokers: true, variantBudget: 700 }
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logs.length });
    return decide(view, cpuRandom(game, seat), profile);
}

// ヒント：おすすめの手（strong の探し方。操作する番でなければ null）
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    const view = createGameView(game, seat, { since: game.logs.length });
    return decide(view, cpuRandom(game, seat), { ...PROFILES.strong, saveJokers: false });
}

// seat の CPU に1手打たせる。決めた手が断られたら、引く（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return game.applyCommand(seat, { type: 'draw' });
}

// ---- 組の候補 ----

const KINDS = COLORS.flatMap(c => Array.from({ length: MAX_NUMBER }, (_, i) => `${c}${i + 1}`));
const KIND_INDEX = new Map(KINDS.map((kind, i) => [kind, i]));

// arr から、大きさが min〜max の組み合わせをすべて挙げる
function subsets(arr, min, max) {
    const out = [];
    const walk = (start, picked) => {
        if (picked.length >= min) out.push([...picked]);
        if (picked.length >= max) return;
        for (let i = start; i < arr.length; i++) walk(i + 1, [...picked, arr[i]]);
    };
    walk(0, []);
    return out;
}

/**
 * 手札のタイルの種類ごとの枚数（counts）とジョーカーの枚数から、作れる組の候補を挙げる
 * 候補：{ seq: 並び（種類。ジョーカーは 'J'）, jokers, size, value（組としての数字の合計）, face（ジョーカーを除くタイルの点） }
 */
function buildCandidates(counts, jokers, maxJokers) {
    const has = (kind) => counts[KIND_INDEX.get(kind)] > 0;
    const out = [];
    for (let n = 1; n <= MAX_NUMBER; n++) {
        const colors = COLORS.filter(c => has(`${c}${n}`));
        for (const subset of subsets(colors, 3, 4)) out.push({ seq: subset.map(c => `${c}${n}`), jokers: 0, size: subset.length, value: n * subset.length, face: n * subset.length });
        if (jokers > 0 && maxJokers > 0) {
            for (const subset of subsets(colors, 2, 3)) out.push({ seq: [...subset.map(c => `${c}${n}`), 'J'], jokers: 1, size: subset.length + 1, value: n * (subset.length + 1), face: n * subset.length });
        }
    }
    for (const color of COLORS) {
        for (let s = 1; s <= MAX_NUMBER - 2; s++) {
            const seq = [];
            let missing = 0;
            let value = 0;
            let face = 0;
            for (let n = s; n <= MAX_NUMBER; n++) {
                const kind = `${color}${n}`;
                if (has(kind)) {
                    seq.push(kind);
                    face += n;
                } else {
                    if (missing >= Math.min(maxJokers, jokers)) break;
                    missing++;
                    seq.push('J');
                }
                value += n;
                const plain = seq.length - missing;
                if (seq.length >= 3 && plain >= 2) out.push({ seq: [...seq], jokers: missing, size: seq.length, value, face });
            }
        }
    }
    return out;
}

// 候補の並べ方：大きい組・点の高い組から（探す数に上限があるので、よい組み合わせを先に見る）
const byWeight = (a, b) => b.size - a.size || b.value - a.value || a.jokers - b.jokers;

/**
 * 場のどの組にも足せる種類を挙げる（1枚を足したあとも組になる種類）
 * pool：手札のタイルの id
 */
function attachableKinds(table, pool) {
    const kinds = new Set();
    let jokerFits = false;
    const sample = new Map();
    pool.forEach(t => { if (!isJoker(t) && !sample.has(kindOf(t))) sample.set(kindOf(t), t); });
    for (const set of table) {
        for (const [kind, tile] of sample) if (!kinds.has(kind) && !set.includes(tile) && arrangeSet([...set, tile])) kinds.add(kind);
        if (!jokerFits && arrangeSet([...set, 'J1']) !== null && !set.includes('J1')) jokerFits = true;
        if (!jokerFits && !set.includes('J2') && arrangeSet([...set, 'J2']) !== null) jokerFits = true;
    }
    return { kinds, jokerFits };
}

/**
 * pool のタイルから出せる新しい組の組み合わせを探す
 *   pool：使えるタイルの id（手札。組み替えのときは、外したタイルも入れる）
 *   freed：pool のうち、必ず新しい組に使うタイル（場から外したもの）
 *   bonus：組み替えで、手札から場へ移したタイルの数（出せた枚数に足す）
 * 返す値：{ sets: [[id…]…], score, placed, jokers } か、出せる組み合わせがなければ null
 */
function search({ pool, freed = [], bonus = 0, table, melded, profile, budget, maxJokers = 1 }) {
    const ids = new Map();   // 種類 → 手札の id
    const jokerIds = [];
    for (const t of pool) {
        if (isJoker(t)) jokerIds.push(t);
        else {
            const kind = kindOf(t);
            if (!ids.has(kind)) ids.set(kind, []);
            ids.get(kind).push(t);
        }
    }
    const counts = new Int8Array(KINDS.length);
    ids.forEach((list, kind) => { counts[KIND_INDEX.get(kind)] = list.length; });
    const candidates = buildCandidates(counts, jokerIds.length, maxJokers).sort(byWeight);
    const need = new Map();
    let needJokers = 0;
    for (const t of freed) {
        if (isJoker(t)) needJokers++;
        else need.set(kindOf(t), (need.get(kindOf(t)) ?? 0) + 1);
    }
    const { kinds: attach, jokerFits } = melded ? attachableKinds(table, pool) : { kinds: new Set(), jokerFits: false };
    const total = pool.length;
    const used = new Int8Array(KINDS.length);
    let jokersLeft = jokerIds.length;
    let best = null;
    let nodes = 0;
    const chosen = [];

    const leaf = (placed, value, face, jokersUsed) => {
        if (chosen.length === 0 && !melded) return;
        if (!melded && value < INITIAL_POINTS) return;
        for (const [kind, n] of need) if (used[KIND_INDEX.get(kind)] < n) return;
        if (jokersUsed < needJokers) return;
        let ext = 0;
        if (melded) {
            let plainLeft = 0;
            for (const kind of attach) {
                const left = counts[KIND_INDEX.get(kind)] - used[KIND_INDEX.get(kind)];
                if (left > 0) ext += 1;
            }
            const jokerLeft = jokerIds.length - jokersUsed;
            for (let i = 0; i < KINDS.length; i++) plainLeft += counts[i] - used[i];
            if (jokerFits && jokerLeft > 0 && plainLeft <= ext) ext += jokerLeft;
        }
        if (placed - freed.length + bonus + ext < 1) return;
        const left = total - placed;
        const out = left - ext <= 0;
        let score = (placed - freed.length + bonus + ext * 0.9) * 1000 + face;
        if (out) score += 1e6;
        else if (profile.saveJokers) score -= jokersUsed * (total <= 4 ? 1000 : 4500);
        if (!best || score > best.score) best = { score, chosen: [...chosen], placed, jokers: jokersUsed };
    };

    const walk = (from, placed, value, face, jokersUsed) => {
        leaf(placed, value, face, jokersUsed);
        for (let i = from; i < candidates.length; i++) {
            if (++nodes > budget) return;
            const c = candidates[i];
            if (c.jokers > jokersLeft) continue;
            let ok = true;
            const taken = [];
            for (const kind of c.seq) {
                if (kind === 'J') continue;
                const k = KIND_INDEX.get(kind);
                if (used[k] >= counts[k]) {
                    ok = false;
                    break;
                }
                used[k]++;
                taken.push(k);
            }
            if (ok) {
                jokersLeft -= c.jokers;
                chosen.push(c);
                walk(i, placed + c.size, value + c.value, face + c.face, jokersUsed + c.jokers);
                chosen.pop();
                jokersLeft += c.jokers;
            }
            taken.forEach(k => { used[k]--; });
            if (nodes > budget) return;
        }
    };
    walk(0, 0, 0, 0, 0);
    if (!best) return null;
    // 候補を、実際のタイルの id に直す
    const stock = new Map([...ids].map(([kind, list]) => [kind, [...list]]));
    const spare = [...jokerIds];
    const sets = best.chosen.map(c => c.seq.map(kind => (kind === 'J' ? spare.shift() : stock.get(kind).shift())));
    return { sets, score: best.score, placed: best.placed, jokers: best.jokers };
}

// ---- 場の組み替え（strong） ----

// 場の組から1枚を外した形（外したタイルは、手札のタイルと一緒に新しい組に使う）と、ジョーカーを手札のタイルと入れ替えた形
function variantsOf(table, hand) {
    const out = [];
    table.forEach((set, idx) => {
        const shape = analyzeSet(set);
        if (!shape) return;
        const replace = (sets) => table.flatMap((s, i) => (i === idx ? sets : [s]));
        const n = set.length;
        if (shape.type === 'run') {
            if (n >= 4) {
                out.push({ table: replace([set.slice(1)]), freed: [set[0]], swapIn: [] });
                out.push({ table: replace([set.slice(0, -1)]), freed: [set.at(-1)], swapIn: [] });
            }
            for (let i = 3; i <= n - 4; i++) out.push({ table: replace([set.slice(0, i), set.slice(i + 1)]), freed: [set[i]], swapIn: [] });
        } else if (n === 4) {
            set.forEach((t, i) => out.push({ table: replace([set.filter((_, j) => j !== i)]), freed: [t], swapIn: [] }));
        }
        // ジョーカーを、同じ役の手札のタイルと入れ替える
        const plainColors = new Set(set.filter(t => !isJoker(t)).map(colorOf));
        set.forEach((tile, p) => {
            if (!isJoker(tile)) return;
            const wanted = shape.values[p];
            const swap = hand.find(t => !isJoker(t) && numberOf(t) === wanted
                && (shape.type === 'run' ? plainColors.has(colorOf(t)) : !plainColors.has(colorOf(t))));
            if (!swap) return;
            const next = set.map((t, i) => (i === p ? swap : t));
            if (analyzeSet(next)) out.push({ table: replace([next]), freed: [tile], swapIn: [swap] });
        });
    });
    return out;
}

// 外したタイルが、手札のタイルと組になれる見込みがあるか（なければ、探さない）
function promising(freed, hand) {
    const counts = new Int8Array(KINDS.length);
    let jokers = 0;
    hand.forEach(t => {
        if (isJoker(t)) jokers++;
        else counts[KIND_INDEX.get(kindOf(t))]++;
    });
    const f = freed[0];
    if (isJoker(f)) return buildCandidates(counts, jokers + 1, 1).some(c => c.jokers === 1);
    counts[KIND_INDEX.get(kindOf(f))]++;
    return buildCandidates(counts, jokers, 1).some(c => c.seq.includes(kindOf(f)));
}

// ---- 決め方 ----

function decide(view, random, profile) {
    if (view.phase === 'end' || view.turn !== view.you) return null;
    const me = view.players[view.you];
    const draw = { type: 'draw' };
    const plan = profile.name === 'easy' ? easyPlay(view, me, random, profile) : fullPlay(view, me, profile);
    return plan ?? draw;
}

// 組んだ場を操作の形にする。決まりに合わなければ null
function toCommand(view, me, baseTable, sets, hand, profile) {
    const table = [...baseTable.map(s => [...s]), ...sets.map(s => [...s])];
    const left = [...hand.filter(t => !sets.flat().includes(t))];
    if (me.melded) {
        // 余ったタイルを、場の組の端に足す（ジョーカーは、取っておく設定のときは、最後の1枚のときだけ）
        let changed = true;
        while (changed) {
            changed = false;
            for (const tile of [...left].sort((a, b) => Number(isJoker(a)) - Number(isJoker(b)))) {
                if (isJoker(tile) && profile.saveJokers && left.length > 1) continue;
                const at = table.findIndex(s => arrangeSet([...s, tile]) !== null);
                if (at < 0) continue;
                table[at] = arrangeSet([...table[at], tile]);
                left.splice(left.indexOf(tile), 1);
                changed = true;
                break;
            }
        }
    }
    const check = checkPlay({ table: view.table, hand: view.hand, melded: me.melded, newTable: table });
    return check.ok ? { type: 'play', table: check.sets } : null;
}

function fullPlay(view, me, profile) {
    const hand = view.hand;
    const melded = me.melded;
    let best = search({ pool: hand, table: view.table, melded, profile, budget: profile.budget });
    let base = view.table;
    let swapIn = [];
    if (profile.rearrange && melded) {
        for (const v of variantsOf(view.table, hand)) {
            const rest = hand.filter(t => !v.swapIn.includes(t));
            if (!promising(v.freed, rest)) continue;
            const found = search({ pool: [...rest, ...v.freed], freed: v.freed, bonus: v.swapIn.length, table: v.table, melded, profile, budget: profile.variantBudget });
            if (found && (!best || found.score > best.score + 1)) {
                best = found;
                base = v.table;
                swapIn = v.swapIn;
            }
        }
    }
    if (!best) return singleAttach(view, me, profile);
    return toCommand(view, me, base, best.sets, hand.filter(t => !swapIn.includes(t)), profile) ?? singleAttach(view, me, profile);
}

// 組み合わせがなくても、1枚を場の組に足せるなら足す
function singleAttach(view, me, profile) {
    if (!me.melded) return null;
    const hand = sortTiles(view.hand);
    for (const tile of hand) {
        if (isJoker(tile) && profile.saveJokers && hand.length > 1) continue;
        const at = view.table.findIndex(s => arrangeSet([...s, tile]) !== null);
        if (at < 0) continue;
        const table = view.table.map((s, i) => (i === at ? arrangeSet([...s, tile]) : s));
        const check = checkPlay({ table: view.table, hand: view.hand, melded: true, newTable: table });
        if (check.ok) return { type: 'play', table: check.sets };
    }
    return null;
}

// やさしい：1つの組か、1枚の足しだけを出す
function easyPlay(view, me, random, profile) {
    if (random() < profile.thinks) return fullPlay(view, me, PROFILES.normal);
    const hand = view.hand.filter(t => !isJoker(t));
    const counts = new Int8Array(KINDS.length);
    const ids = new Map();
    hand.forEach(t => {
        counts[KIND_INDEX.get(kindOf(t))]++;
        if (!ids.has(kindOf(t))) ids.set(kindOf(t), []);
        ids.get(kindOf(t)).push(t);
    });
    const moves = buildCandidates(counts, 0, 0)
        .filter(c => me.melded || c.value >= INITIAL_POINTS)
        .map(c => {
            const taken = new Map();
            const set = c.seq.map(kind => {
                const i = taken.get(kind) ?? 0;
                taken.set(kind, i + 1);
                return ids.get(kind)[i];
            });
            return { type: 'play', table: [...view.table, set] };
        });
    if (me.melded) {
        for (const tile of hand) {
            const at = view.table.findIndex(s => arrangeSet([...s, tile]) !== null);
            if (at >= 0) moves.push({ type: 'play', table: view.table.map((s, i) => (i === at ? arrangeSet([...s, tile]) : s)) });
        }
    }
    if (moves.length === 0 || random() < profile.skip) return null;
    const move = moves[Math.floor(random() * moves.length)];
    const check = checkPlay({ table: view.table, hand: view.hand, melded: me.melded, newTable: move.table });
    return check.ok ? { type: 'play', table: check.sets } : null;
}
