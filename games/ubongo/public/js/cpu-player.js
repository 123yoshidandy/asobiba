/**
 * CPU とヒント（DOM に依存しない。ゲームの乱数は使わない）
 * CPU が解き終える時刻は、ルールの側（game.js の cpuFinishTime）がシードから決める。ここでは宝石の列を選ぶ
 * suggest(state, seat)：その席が今できる操作（解くときは解答、宝石のときは列）。ヒント・テスト・通し試験で使う
 */

import { solve } from './solver.js';
import { placedCells } from './pieces.js';
import { puzzleOf, pickerOf, reachableRows, cpuFinishTime, GEMS_PER_TAKE, GEM_COLORS, GEM_ROWS, REACH, sortedCounts } from './game.js';
import { createRandom } from './random.js';

// 列の宝石を取ったあとの点（多い色をさらに伸ばすほど高い。同じ色ばかりの順位の決め方に合わせる）
function scoreRow(state, seat, row, focus) {
    const gems = { ...state.gems[seat] };
    state.gemRows[row].slice(0, GEMS_PER_TAKE).forEach(color => { gems[color] += 1; });
    const counts = sortedCounts(gems);
    if (!focus) return counts.reduce((sum, n) => sum + n, 0);
    // 一番多い色を重く、2番目以降を軽く（同点のときの比べ方）
    return counts.reduce((sum, n, i) => sum + n * 100 ** (counts.length - 1 - i) / 100 ** (counts.length - 2), 0);
}

// ===== つよい：終局まで何度も打ち進めて、勝つ割合の高い列を選ぶ =====
// 使うのは画面に出ている情報だけ。各列の見えている分より奥の宝石と、この先の解く順は、毎回でたらめに決める

const SAMPLES = 60;
const SHOWN = 8;                            // 画面に出る、列の手前の宝石の数
const WEIGHTS = [100, 1, 1e-2, 1e-4, 1e-6, 1e-8];

const value = (counts) => [...counts].sort((a, b) => b - a).reduce((sum, n, i) => sum + n * WEIGHTS[i], 0);

// 打ち進めるときの列の選び方（色をそろえる。rows は色の番号の並びで、末尾が手前）
function greedyRow(sim, seat, reach) {
    const pawn = sim.pawns[seat];
    const counts = sim.gems[seat];
    let best = pawn;
    let bestScore = -Infinity;
    for (let row = Math.max(0, pawn - reach); row <= Math.min(GEM_ROWS - 1, pawn + reach); row++) {
        const gems = sim.rows[row];
        if (gems.length === 0) continue;
        const next = counts.slice();
        for (let i = 1; i <= Math.min(GEMS_PER_TAKE, gems.length); i++) next[gems[gems.length - i]] += 1;
        const score = value(next) - Math.abs(row - pawn) * 1e-9;
        if (score > bestScore) {
            best = row;
            bestScore = score;
        }
    }
    return best;
}

function take(sim, seat, row) {
    const gems = sim.rows[row];
    for (let i = 0; i < GEMS_PER_TAKE && gems.length > 0; i++) sim.gems[seat][gems.pop()] += 1;
    sim.pawns[seat] = row;
}

// 打ち進めに使う乱数の種は、画面に出ている情報だけから作る（ゲームのシードは使わない）
const publicSeed = (state, seat) => [state.round, state.collect.index, seat, ...state.pawns, ...state.gems.flatMap(g => GEM_COLORS.map(c => g[c]))]
    .reduce((h, n) => Math.imul(h ^ (n + 1), 0x01000193) >>> 0, 0x811C9DC5);

function searchRow(state, seat, rows) {
    const random = createRandom(publicSeed(state, seat));
    const gems = state.players.map((_, s) => GEM_COLORS.map(c => state.gems[s][c]));
    const shown = state.gemRows.map(row => row.slice(0, SHOWN).map(c => GEM_COLORS.indexOf(c)));
    // 見えていない宝石：全体から、取られた分と見えている分を除いたもの
    const left = GEM_COLORS.map((_, i) => GEM_ROWS * 12 / GEM_COLORS.length - gems.reduce((sum, g) => sum + g[i], 0) - shown.flat().filter(c => c === i).length);
    const hidden = left.flatMap((n, color) => Array(Math.max(0, n)).fill(color));
    const totals = rows.map(() => 0);
    for (let sample = 0; sample < SAMPLES; sample++) {
        const pool = hidden.slice();
        for (let i = pool.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        const full = state.gemRows.map((row, r) => shown[r].concat(pool.splice(0, Math.max(0, row.length - SHOWN))).reverse());
        const seed = Math.floor(random() * 0x100000000);
        const orders = [];
        for (let round = state.round + 1; round <= state.rounds; round++) {
            orders.push(state.players
                .map((_, s) => ({ s, t: cpuFinishTime({ seed, round, seat: s, level: s === seat ? 'strong' : 'normal', timeLimit: state.timeLimit, difficulty: state.difficulty }) }))
                .filter(x => x.t !== null)
                .sort((a, b) => a.t - b.t)
                .map(x => x.s));
        }
        rows.forEach((row, k) => {
            const sim = { rows: full.map(r => r.slice()), pawns: state.pawns.slice(), gems: gems.map(g => g.slice()) };
            take(sim, seat, row);
            const rest = state.collect.order;
            for (let i = state.collect.index + 1; i < rest.length; i++) take(sim, rest[i], greedyRow(sim, rest[i], REACH[i] ?? 0));
            for (const order of orders) order.forEach((s, i) => take(sim, s, greedyRow(sim, s, REACH[i] ?? 0)));
            const scores = sim.gems.map(value);
            const top = Math.max(...scores);
            const mine = scores[seat];
            const other = Math.max(...scores.filter((_, s) => s !== seat));
            totals[k] += (mine === top ? 1 / scores.filter(x => x === top).length : 0) + (mine - other) * 1e-6;
        });
    }
    return rows[totals.indexOf(Math.max(...totals))];
}

// 宝石の列を選ぶ。やさしい CPU は数だけを見て、ふつうは色をそろえ、つよい CPU は先まで打ち進めて選ぶ
export function chooseRow(state, seat) {
    const rows = reachableRows(state);
    if (rows.length > 1 && state.level === 'strong' && state.players[seat].isCPU && state.players.length > 1) return searchRow(state, seat, rows);
    const focus = state.level !== 'easy' || !state.players[seat].isCPU;
    let best = rows[0];
    let bestScore = -Infinity;
    for (const row of rows) {
        const score = scoreRow(state, seat, row, focus) - Math.abs(row - state.pawns[seat]) * 1e-6;
        if (score > bestScore) {
            best = row;
            bestScore = score;
        }
    }
    return best;
}

// CPU が今する操作（宝石を取る番の CPU がいれば { seat, command }）。なければ null
export function cpuCommand(state) {
    const seat = pickerOf(state);
    if (seat === null || !state.players[seat].isCPU) return null;
    return { seat, command: { type: 'pick', row: chooseRow(state, seat) } };
}

// おすすめの操作
export function suggest(state, seat) {
    if (state.phase === 'play' && state.results[seat] === null) {
        const puzzle = puzzleOf(state, seat);
        const solution = solve(puzzle.shape, puzzle.pieces)[0];
        return solution ? { type: 'submit', placements: solution } : null;
    }
    if (state.phase === 'collect' && pickerOf(state) === seat) return { type: 'pick', row: chooseRow(state, seat) };
    return null;
}

const cellKeys = (placement) => placedCells(placement).map(([x, y]) => `${x},${y}`);
const sameCells = (a, b) => a.id === b.id && cellKeys(a).sort().join(' ') === cellKeys(b).sort().join(' ');

// ヒント：盤面に正しいピースを1つ置く。置いてあるピースのままで解けるならその続き、
// 解けなければ解答の1つから選び、ぶつかるピースをトレイに戻す
// 返り値 { place, remove: [ピースの id] }。置くものがなければ null
export function hintMove(puzzle, placed) {
    const continued = solve(puzzle.shape, puzzle.pieces, { fixed: placed })[0];
    if (continued) {
        const place = continued.find(p => !placed.some(q => q.id === p.id));
        return place ? { place, remove: [] } : null;
    }
    const solution = solve(puzzle.shape, puzzle.pieces)[0];
    if (!solution) return null;
    const place = solution.find(p => !placed.some(q => sameCells(p, q)));
    if (!place) return null;
    const cells = new Set(cellKeys(place));
    const remove = placed.filter(q => q.id === place.id || cellKeys(q).some(k => cells.has(k))).map(q => q.id);
    return { place, remove };
}
