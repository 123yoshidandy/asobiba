/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（公開された情報と、自分の個人の目標）だけを見て決める。袋から次に出るダイスや、ほかの人の個人の目標はのぞかない
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。迷いは、ゲームが持つ cpuSalt と状態から作った別の乱数で決める
 *
 * ふつう：窓の良さを点にし（埋まったマス、個人の目標、公共の目標、空きマスに置ける色と目の数）、置いたあとの点が一番高い手を選ぶ
 *   - 置ける場所を残す：空きマスごとに、置ける（色・目）の組の数を数え、0になるマスは大きく減点する
 *   - 目標に寄せる：行・列の目標は、まだ重なりのない行・列を埋まり具合で見込み、組の目標は今の組の数で数える
 *   - 置けないときや、点が十分に上がるときは、やっとこ・砥石・コルクの定規を使う（ほかの道具は使わない）
 *   - 1人用は、取ったダイスと道具の払いに使ったダイスの目だけ目標の点が下がるので、その分を足して比べる
 *   - ダイスを取る手の30% は、うっかり置ける手から無作為に選ぶ（NORMAL_CARELESS。ヒントはしない）
 * つよい：窓選びと、ダイスを取る手は、終局までの試し打ちで選ぶ（見積もりは TUNING.strong で、候補を絞るのと試し打ちの中で使う）。
 *         道具で置く場所・目を選ぶのと、取ったあとの手は、見積もりで選ぶ。試し打ちの回数は SEARCH（オンラインは ONLINE_SEARCH）
 * やさしい：置けるところから、ほぼ無作為に選ぶ（1手ごとに15%だけ、ふつうの手）。道具は使わない
 */

import { createRandom, hashSeed } from './random.js';
import { createGameView } from './game-view.js';
import { COLORS, CELLS, ROUNDS, PATTERNS, TOOLS, OBJECTIVES, SOLO_DICE, SOLO_OPEN_PENALTY } from './data.js';
import { canPlace, legalCells, orthogonal, around, diagonal, isEdge, matchesCell, objectiveScore, privateScore, scoreWindow } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };

// 旧い強さの id（保存・部屋の設定に残っているもの）を今の3段階に直す
export const normalizeLevel = createNormalizeLevel();

const EASY_SENSIBLE = 0.15; // やさしい：この確率でだけ、ふつうの手を選ぶ
const NORMAL_CARELESS = 0.3; // ふつう：ダイスを取る手のうち、この確率でうっかり置ける手から無作為に選ぶ（つよいとヒントはしない）

// 道具を使うとき、置くより良いと言える点の差（小さいほど道具を使う）。normal・strong ごと
export const TUNING = {
    normal: { toolMargin: 1.2, filled: 1, priv: 0.9, obj: 0.9, zero: 2.2, few: 0.6, some: 0.2 },
    strong: { toolMargin: 1.2, filled: 1, priv: 1.3, obj: 0.9, zero: 3.5, few: 1, some: 0.2 }
};
let W = TUNING.normal; // いま決めている CPU の重み（chooseCommand が強さに応じて入れ替える）
const CPU_TOOLS = ['grozing', 'grinding', 'cork'];

const cpuRandom = (game, seat) => createRandom((game.cpuSalt ^ Math.imul(game.commands.length + 1, 0x9E3779B1) ^ Math.imul(seat + 1, 0x85EBCA6B)) >>> 0);

const ROW_LINES = Array.from({ length: 4 }, (_, r) => Array.from({ length: 5 }, (_, c) => r * 5 + c));
const COL_LINES = Array.from({ length: 5 }, (_, c) => Array.from({ length: 4 }, (_, r) => r * 5 + c));

// 空きマス i に置ける（色・目）の組の数（すでにあるダイスとの縦横の決まりと、マスの制約だけを見る）
function options(window, pattern, i) {
    let n = 0;
    const near = orthogonal(i).map(j => window[j]).filter(Boolean);
    for (const color of COLORS) {
        if (near.some(d => d.color === color)) continue;
        for (let value = 1; value <= 6; value++) {
            if (near.some(d => d.value === value)) continue;
            if (matchesCell(pattern, i, { color, value })) n++;
        }
    }
    return n;
}

// 行・列の目標の見込み：まだ重なりがなければ、埋まり具合の2乗で割り引く
function linePotential(window, lines, key, points) {
    let total = 0;
    for (const cells of lines) {
        const dice = cells.map(i => window[i]).filter(Boolean);
        if (new Set(dice.map(d => d[key])).size !== dice.length) continue;
        const ratio = dice.length / cells.length;
        total += points * (ratio === 1 ? 1 : ratio * ratio * 0.75);
    }
    return total;
}

// 窓の良さ（大きいほどよい）
export function evaluate(window, pattern, { objectives, privates }) {
    let score = 0;
    const filled = window.filter(Boolean).length;
    score += filled * W.filled;
    score += Math.max(...privates.map(c => privateScore(window, c))) * W.priv;
    for (const id of objectives) {
        const points = OBJECTIVES[id].points;
        if (id === 'rowColor') score += linePotential(window, ROW_LINES, 'color', points);
        else if (id === 'colColor') score += linePotential(window, COL_LINES, 'color', points);
        else if (id === 'rowShade') score += linePotential(window, ROW_LINES, 'value', points);
        else if (id === 'colShade') score += linePotential(window, COL_LINES, 'value', points);
        else score += objectiveScore(window, id) * W.obj;
    }
    // 置ける場所を残す
    for (let i = 0; i < CELLS; i++) {
        if (window[i]) continue;
        const n = options(window, pattern, i);
        if (n === 0) score -= W.zero;
        else if (n <= 2) score -= W.few;
        else if (n <= 5) score -= W.some;
    }
    return score;
}

const placed = (window, cell, die) => {
    const next = [...window];
    next[cell] = die;
    return next;
};

// 置ける手を全部挙げ、良さを付ける
function draftOptions(view, me, pattern, context) {
    const list = [];
    for (const die of view.pool) {
        for (const cell of legalCells(me.window, pattern, die)) {
            // 1人用は、プールに残ったダイスの目が目標の点になるので、取ったダイスの目だけ目標が下がる
            const solo = view.solo ? die.value : 0;
            list.push({ command: { type: 'draft', die: die.id, cell }, value: evaluate(placed(me.window, cell, die), pattern, context) + solo });
        }
    }
    return list;
}

// 道具（やっとこ・砥石・コルクの定規）を使う手
function toolOptions(view, me, pattern, context) {
    const list = [];
    if (view.turn.toolUsed || view.turn.drafted) return list;
    for (const tool of view.tools) {
        if (!CPU_TOOLS.includes(tool.id)) continue;
        for (const die of view.pool) {
            // 払い：1人用はプールの同じ色のダイス（選ぶダイスとは別）、ほかは好意トークン
            let pay = null;
            let cost;
            if (view.solo) {
                if (tool.used) continue;
                pay = view.pool.find(d => d.color === TOOLS[tool.id].color && d.id !== die.id);
                if (!pay) continue;
                // 払ったダイスはラウンドトラックに行かないので、その目だけ目標の点が下がる
                cost = -pay.value;
            } else {
                if (me.tokens < tool.cost) continue;
                cost = tool.cost;
            }
            const variants = [];
            if (tool.id === 'grozing') [-1, 1].forEach(delta => { if (die.value + delta >= 1 && die.value + delta <= 6) variants.push({ changed: { ...die, value: die.value + delta }, extra: { delta } }); });
            if (tool.id === 'grinding') variants.push({ changed: { ...die, value: 7 - die.value }, extra: {} });
            if (tool.id === 'cork') variants.push({ changed: die, extra: {}, alone: true });
            for (const v of variants) {
                const cells = v.alone ? legalCells(me.window, pattern, v.changed, { alone: true }) : legalCells(me.window, pattern, v.changed);
                for (const cell of cells) {
                    const command = { type: 'tool', tool: tool.id, die: die.id, cell, ...v.extra };
                    if (pay) command.pay = pay.id;
                    list.push({ command, value: evaluate(placed(me.window, cell, v.changed), pattern, context) - cost });
                }
            }
        }
    }
    return list;
}

// ---- 手を選ぶ ----

// 人の席のおすすめの手（ヒント）。CPU（ふつう）と同じ判断を、その席のビューだけで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver()) return null;
    return chooseCommand(game, seat, 'normal', false);
}

// careless：ふつうのうっかりを入れるか（ヒントは入れない）
export function chooseCommand(game, seat, level = game.players[seat].cpuLevel, careless = true, search = SEARCH) {
    const prev = W;
    W = TUNING[normalizeLevel(level) === 'strong' ? 'strong' : 'normal'];
    try {
        return decideCommand(game, seat, level, careless, search);
    } finally {
        W = prev;
    }
}

function decideCommand(game, seat, level, careless, search) {
    level = normalizeLevel(level);
    const view = createGameView(game, seat);
    if (!view.actors.includes(seat)) return null;
    const rand = cpuRandom(game, seat);
    // やさしいは、1手ごとに15%だけふつうの手を選ぶ（それ以外は無作為）
    const random = level === 'easy' && rand() >= EASY_SENSIBLE;
    // ふつうのうっかり（ダイスを取る手だけ）
    const slip = level === 'normal' && careless && rand() < NORMAL_CARELESS;
    if (level === 'easy' && !random) level = 'normal';
    const me = view.players[seat];
    // つよい：窓選びと、ダイスを取る手は、先の試し打ちで選ぶ
    if (level === 'strong' && view.phase === 'choose') return { type: 'choose', pattern: searchPattern(view, search) };
    if (view.phase === 'choose') return { type: 'choose', pattern: random ? me.offers[Math.floor(rand() * me.offers.length)] : choosePattern(me, rand) };
    const pattern = PATTERNS[me.pattern];
    const context = { objectives: view.objectives, privates: me.privates };
    const pending = view.pending;
    if (pending?.kind === 'fluxValue') {
        // 置いたときの良さが一番高い目
        let best = { value: 1, v: -Infinity };
        for (let value = 1; value <= 6; value++) {
            const die = { id: pending.die, color: pending.color, value };
            for (const cell of legalCells(me.window, pattern, die)) {
                const v = evaluate(placed(me.window, cell, die), pattern, context);
                if (v > best.v) best = { value, v };
            }
        }
        return { type: 'fluxValue', value: random ? 1 + Math.floor(rand() * 6) : best.value };
    }
    if (pending?.kind === 'place') {
        const die = view.pool.find(d => d.id === pending.die);
        const cells = legalCells(me.window, pattern, die);
        if (!cells.length) return { type: 'place', cell: null };
        if (random) return { type: 'place', cell: cells[Math.floor(rand() * cells.length)] };
        const best = cells.map(cell => ({ cell, v: evaluate(placed(me.window, cell, die), pattern, context) })).sort((a, b) => b.v - a.v)[0];
        return { type: 'place', cell: best.cell };
    }
    if (view.turn.drafted) return { type: 'end' };
    const drafts = draftOptions(view, me, pattern, context);
    if (random || (slip && drafts.length)) {
        if (!drafts.length) return { type: 'end' };
        return drafts[Math.floor(rand() * drafts.length)].command;
    }
    const tools = toolOptions(view, me, pattern, context);
    if (level === 'strong') return searchTurn(view, drafts, tools, search);
    const bestDraft = drafts.sort((a, b) => b.value - a.value)[0] ?? null;
    const bestTool = tools.sort((a, b) => b.value - a.value)[0] ?? null;
    // 道具は、置けないときか、置くより十分に良いときだけ
    if (bestTool && (!bestDraft || bestTool.value > bestDraft.value + W.toolMargin)) return bestTool.command;
    if (bestDraft) return bestDraft.command;
    return { type: 'end' };
}

// 窓：個人の目標の色のマスが多く、難しすぎないもの
function choosePattern(me, rand) {
    const score = (id) => {
        const p = PATTERNS[id];
        const mine = p.cells.filter(c => c && c.color && me.privates.includes(c.color)).length;
        return p.difficulty * 0.6 + mine * 0.8 - (p.difficulty >= 6 ? 1 : 0) + rand() * 0.2;
    };
    return [...me.offers].sort((a, b) => score(b) - score(a))[0];
}

// ---- つよい：試し打ち ----
// 袋の残り（色ごとの数は公開）から先のダイスを引き直し、全員が軽い打ち方で終局まで進めた点で、手を比べる。
// 使うのは自分の席のビューだけ（ほかの人の個人の目標は、色を当てずっぽうに置く）

// rollouts・pattern：試し打ちの回数（全部の候補の合計。人数で割る）。drafts・tools：調べる候補の数。prior：見積もりの点への重み。win：勝ちの加点
export const SEARCH = { rollouts: 1100, drafts: 10, tools: 4, prior: 0.25, win: 6, pattern: 320 };
// オンライン対戦のサーバー用。人の番になるまで CPU の手を続けて計算するので、回数を減らす
export const ONLINE_SEARCH = { ...SEARCH, rollouts: 550, pattern: 160 };

const CELL_LIST = Array.from({ length: CELLS }, (_, i) => i);
const NEAR = CELL_LIST.map(orthogonal);
const AROUND = CELL_LIST.map(around);
const DIAG = CELL_LIST.map(diagonal);
const EDGE = CELL_LIST.map(isEdge);
const BITS = Array.from({ length: 64 }, (_, m) => m.toString(2).split('1').length - 1);
const code = (d) => COLORS.indexOf(d.color) * 6 + d.value - 1;
const colorOf = (d) => (d / 6) | 0;
const valueOf = (d) => d % 6;

// 窓の制約を、置ける色と目の組（ビット）にする
function masks(patternId) {
    const cells = PATTERNS[patternId].cells;
    return {
        color: CELL_LIST.map(i => (cells[i]?.color ? 1 << COLORS.indexOf(cells[i].color) : 31)),
        value: CELL_LIST.map(i => (cells[i]?.value ? 1 << (cells[i].value - 1) : 63))
    };
}

// 試し打ちの中の1人分
function seatState(window, patternId, priv) {
    const s = { w: new Int8Array(CELLS).fill(-1), m: masks(patternId), priv: priv.map(c => COLORS.indexOf(c)), filled: 0, colors: [0, 0, 0, 0, 0], values: [0, 0, 0, 0, 0, 0], sums: [0, 0, 0, 0, 0] };
    window.forEach((d, i) => { if (d) put(s, i, code(d)); });
    return s;
}

function put(s, cell, d) {
    s.w[cell] = d;
    s.filled += 1;
    s.colors[colorOf(d)] += 1;
    s.values[valueOf(d)] += 1;
    s.sums[colorOf(d)] += valueOf(d) + 1;
}

function take(s, cell) {
    const d = s.w[cell];
    s.w[cell] = -1;
    s.filled -= 1;
    s.colors[colorOf(d)] -= 1;
    s.values[valueOf(d)] -= 1;
    s.sums[colorOf(d)] -= valueOf(d) + 1;
}

function allowed(s, i, d) {
    const w = s.w;
    if (w[i] >= 0 || !(s.m.color[i] >> colorOf(d) & 1) || !(s.m.value[i] >> valueOf(d) & 1)) return false;
    for (const j of NEAR[i]) if (w[j] >= 0 && (colorOf(w[j]) === colorOf(d) || valueOf(w[j]) === valueOf(d))) return false;
    if (!s.filled) return EDGE[i];
    for (const j of AROUND[i]) if (w[j] >= 0) return true;
    return false;
}

// 空きマスの減点
function cellPenalty(s, i) {
    let color = s.m.color[i];
    let value = s.m.value[i];
    for (const j of NEAR[i]) {
        const d = s.w[j];
        if (d < 0) continue;
        color &= ~(1 << colorOf(d));
        value &= ~(1 << valueOf(d));
    }
    const n = BITS[color] * BITS[value];
    const t = TUNING.strong;
    return n === 0 ? t.zero : n <= 2 ? t.few : n <= 5 ? t.some : 0;
}

function lineScore(s, cells, key, points) {
    let mask = 0;
    let n = 0;
    for (const i of cells) {
        const d = s.w[i];
        if (d < 0) continue;
        const bit = 1 << key(d);
        if (mask & bit) return 0;
        mask |= bit;
        n++;
    }
    const ratio = n / cells.length;
    return points * (ratio === 1 ? 1 : ratio * ratio * 0.75);
}

const LINES = {
    rowColor: [ROW_LINES, colorOf], colColor: [COL_LINES, colorOf], rowShade: [ROW_LINES, valueOf], colShade: [COL_LINES, valueOf]
};
const PAIRS = { light: 0, medium: 2, deep: 4 };

// cell のまわりで変わる分の見積もり
function localScore(s, cell, objectives) {
    let score = s.filled * TUNING.strong.filled;
    let priv = 0;
    for (const c of s.priv) priv = Math.max(priv, s.sums[c]);
    score += priv * TUNING.strong.priv;
    for (const id of objectives) {
        const points = OBJECTIVES[id].points;
        const line = LINES[id];
        if (line) score += lineScore(s, line[0][line[0] === ROW_LINES ? (cell / 5) | 0 : cell % 5], line[1], points);
        else if (id in PAIRS) score += Math.min(s.values[PAIRS[id]], s.values[PAIRS[id] + 1]) * points * TUNING.strong.obj;
        else if (id === 'shadeVariety') score += Math.min(...s.values) * points * TUNING.strong.obj;
        else if (id === 'colorVariety') score += Math.min(...s.colors) * points * TUNING.strong.obj;
        else if (id === 'diagonals') {
            const d = s.w[cell];
            let gain = 0;
            if (d >= 0) {
                let own = 0;
                for (const j of DIAG[cell]) {
                    if (s.w[j] < 0 || colorOf(s.w[j]) !== colorOf(d)) continue;
                    own = 1;
                    // 相手がまだ斜めの仲間を持たないなら、相手の分も増える
                    if (!DIAG[j].some(k => k !== cell && s.w[k] >= 0 && colorOf(s.w[k]) === colorOf(d))) gain++;
                }
                gain += own;
            }
            score += gain * points * TUNING.strong.obj;
        }
    }
    if (s.w[cell] < 0) score -= cellPenalty(s, cell);
    for (const j of NEAR[cell]) if (s.w[j] < 0) score -= cellPenalty(s, j);
    return score;
}

// 軽い打ち方：一番よく伸びる（ダイス・マス）を取る。取るものがなければ false
function lightPick(s, pool, objectives, solo) {
    let best = -2;
    let bestDie = -1;
    let bestCell = -1;
    for (let cell = 0; cell < CELLS; cell++) {
        if (s.w[cell] >= 0) continue;
        let before = null;
        for (let k = 0; k < pool.length; k++) {
            if (!allowed(s, cell, pool[k])) continue;
            before ??= localScore(s, cell, objectives);
            put(s, cell, pool[k]);
            const gain = localScore(s, cell, objectives) - before + (solo ? valueOf(pool[k]) + 1 : 0);
            take(s, cell);
            if (gain > best) {
                best = gain;
                bestDie = k;
                bestCell = cell;
            }
        }
    }
    if (bestDie < 0) return false;
    put(s, bestCell, pool[bestDie]);
    pool.splice(bestDie, 1);
    return true;
}

// ラウンドの turnIndex から終局まで進めて、seat から見た点を返す
function playOut(state, rand) {
    const { seats, objectives, solo, you, win } = state;
    const n = seats.length;
    const bag = [...state.bag];
    let pool = [...state.pool];
    let order = state.order;
    let index = state.turnIndex;
    let track = state.track;
    for (let round = state.round; ; round++) {
        for (; index < order.length; index++) lightPick(seats[order[index]], pool, objectives, solo);
        for (const d of pool) track += valueOf(d) + 1;
        if (round >= ROUNDS) break;
        const count = solo ? SOLO_DICE : n * 2 + 1;
        pool = [];
        let total = bag[0] + bag[1] + bag[2] + bag[3] + bag[4];
        for (let k = 0; k < count && total > 0; k++, total--) {
            let r = Math.floor(rand() * total);
            let c = 0;
            while (r >= bag[c]) r -= bag[c++];
            bag[c] -= 1;
            pool.push(c * 6 + Math.floor(rand() * 6));
        }
        if (!solo) {
            const start = (order[0] + 1) % n;
            const first = Array.from({ length: n }, (_, k) => (start + k) % n);
            order = [...first, ...first.slice().reverse()];
        }
        index = 0;
    }
    const totals = seats.map((s, i) => {
        const window = Array.from(s.w, d => (d < 0 ? null : { color: COLORS[colorOf(d)], value: valueOf(d) + 1 }));
        return scoreWindow(window, { objectives, privates: s.priv.map(c => COLORS[c]), tokens: state.tokens[i], openPenalty: solo ? SOLO_OPEN_PENALTY : 1 }).total;
    });
    if (solo) return totals[0] - track;
    const rival = Math.max(...totals.filter((_, i) => i !== you));
    return totals[you] - rival + (totals[you] > rival ? win : totals[you] < rival ? -win : 0);
}

const viewSeed = (view) => hashSeed(JSON.stringify([view.you, view.round, view.turnIndex, view.pool, view.bag, view.players.map(p => [p.tokens, p.pattern, p.window.map(d => (d ? code(d) : -1))])]));

// ほかの人の個人の目標は、自分の色を除いた中から当てずっぽうに置く
function guessPrivates(view, rand) {
    const rest = COLORS.filter(c => !view.players[view.you].privates.includes(c));
    return view.players.map(p => (p.id === view.you ? p.privates : rest.splice(Math.floor(rand() * rest.length), 1)));
}

// 候補を、同じ先の引きで比べながら、下の半分を落としていく
function halving(list, total, seed, run) {
    const seeds = createRandom(seed);
    const rounds = Math.max(1, Math.ceil(Math.log2(list.length)) - 1);
    let alive = list;
    for (let r = 0; r < rounds; r++) {
        const times = Math.max(2, Math.floor(total / rounds / alive.length));
        for (let k = 0; k < times; k++) {
            const next = Math.floor(seeds() * 2 ** 32);
            alive.forEach(item => {
                item.sum += run(item, createRandom(next));
                item.count += 1;
            });
        }
        alive.sort((a, b) => (b.sum / b.count + b.bias) - (a.sum / a.count + a.bias));
        if (r < rounds - 1) alive = alive.slice(0, Math.max(2, Math.ceil(alive.length / 2)));
    }
    return alive[0];
}

function searchTurn(view, drafts, tools, search) {
    const byValue = (a, b) => b.value - a.value;
    const moves = [...drafts.sort(byValue).slice(0, search.drafts), ...tools.sort(byValue).slice(0, search.tools)];
    if (!moves.length) return { type: 'end' };
    const me = view.players[view.you];
    // 取らずに番を終える手も比べる
    const context = { objectives: view.objectives, privates: me.privates };
    moves.push({ command: { type: 'end' }, value: evaluate(me.window, PATTERNS[me.pattern], context) });
    if (moves.length === 1) return moves[0].command;
    const top = Math.max(...moves.map(m => m.value));
    const list = moves.map(m => ({ ...m, sum: 0, count: 0, bias: (m.value - top) * search.prior }));
    const run = (item, rand) => {
        const privates = guessPrivates(view, rand);
        const seats = view.players.map((p, i) => seatState(p.window, p.pattern, privates[i]));
        const tokens = view.players.map(p => p.tokens);
        let pool = view.pool;
        const { command } = item;
        if (command.type !== 'end') {
            const die = view.pool.find(d => d.id === command.die);
            let value = die.value;
            if (command.tool === 'grozing') value += command.delta;
            if (command.tool === 'grinding') value = 7 - value;
            put(seats[view.you], command.cell, code({ color: die.color, value }));
            pool = view.pool.filter(d => d.id !== command.die && d.id !== command.pay);
            // 1人用は、払いがダイス（プールから除くので、目標の点に数えない）
            if (command.tool && !view.solo) tokens[view.you] -= view.tools.find(t => t.id === command.tool).cost;
        }
        return playOut({
            seats, tokens, objectives: view.objectives, solo: view.solo, you: view.you, win: search.win, round: view.round, order: view.order,
            turnIndex: view.turnIndex + 1, pool: pool.map(code), bag: COLORS.map(c => view.bag[c]),
            track: view.roundTrack.flat().reduce((sum, d) => sum + d.value, 0)
        }, rand);
    };
    return halving(list, search.rollouts / view.players.length, viewSeed(view), run).command;
}

// 窓：配られた窓ごとに、最初から終局まで試し打ちして選ぶ
function searchPattern(view, search) {
    const me = view.players[view.you];
    const n = view.players.length;
    const list = me.offers.map(pattern => ({ pattern, sum: 0, count: 0, bias: 0 }));
    const run = (item, rand) => {
        const privates = guessPrivates(view, rand);
        const patterns = view.players.map(p => (p.id === view.you ? item.pattern : p.pattern ?? Math.floor(rand() * PATTERNS.length)));
        const seats = patterns.map((id, i) => seatState(Array(CELLS).fill(null), id, privates[i]));
        const start = Math.floor(rand() * n);
        const first = Array.from({ length: n }, (_, k) => (start + k) % n);
        // 「0 ラウンドの終わり」から始めると、1 ラウンドのダイスから引き直す
        return playOut({
            seats, tokens: patterns.map(id => (view.solo ? 0 : PATTERNS[id].difficulty)), objectives: view.objectives, solo: view.solo, you: view.you, win: search.win,
            round: 0, order: view.solo ? [0, 0] : [...first, ...first.slice().reverse()], turnIndex: 2 * n, pool: [], bag: COLORS.map(c => view.bag[c]), track: 0
        }, rand);
    };
    return halving(list, search.pattern / n, viewSeed(view) ^ hashSeed(me.offers.join(',')), run).pattern;
}

// ---- 進める ----

export function nextCpuSeat(game) {
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export function isCpuTurn(game) {
    return !game.isOver() && nextCpuSeat(game) !== null;
}

// 待っている CPU に1手打たせる。思わぬ形なら、いちばん単純な答えで進める
export function runCpuStep(game, seat = nextCpuSeat(game), level, search) {
    if (seat === null) return null;
    let command = null;
    try {
        command = chooseCommand(game, seat, level, true, search);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return command;
    const fallback = simplestCommand(game, seat);
    return fallback && game.applyCommand(seat, fallback) ? fallback : null;
}

// いちばん単純な答え（窓は1枚目、置くのは最初に置ける場所、目は1、ほかは番を終える）
export function simplestCommand(game, seat) {
    if (game.phase === 'choose') return { type: 'choose', pattern: game.players[seat].offers[0] };
    const pending = game.pending;
    const p = game.players[seat];
    const pattern = PATTERNS[p.pattern];
    if (pending?.kind === 'fluxValue') return { type: 'fluxValue', value: 1 };
    if (pending?.kind === 'place') {
        const die = game.pool.find(d => d.id === pending.die);
        return { type: 'place', cell: legalCells(p.window, pattern, die)[0] ?? null };
    }
    if (!game.turn.drafted) {
        for (const die of game.pool) {
            const cell = legalCells(p.window, pattern, die)[0];
            if (cell !== undefined && canPlace(p.window, pattern, cell, die)) return { type: 'draft', die: die.id, cell };
        }
    }
    return { type: 'end' };
}
