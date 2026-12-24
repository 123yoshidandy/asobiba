/**
 * CPU とヒント。見えない情報はない
 * やさしい：ほとんどでたらめで、ときどき一番多く染まる手。ふつう：自分の1手だけを見て、迷いがある
 * つよい：アルファベータで数手先まで読む（局面の数で打ち切る）
 */

import { COUNT, NEAR, FAR, MAX_PLIES, legalCommands, colOf, rowOf, SIZE } from './rules.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

const WIN = 1e6;
export const CPU_STYLES = {
    easy: { greedy: 0.12 },
    normal: { noise: 90, blunder: 0.08 },
    strong: { depth: 5, nodes: 45000 }
};

const EDGE = Array.from({ length: COUNT }, (_, i) => (colOf(i) === 0 || colOf(i) === SIZE - 1 ? 1 : 0) + (rowOf(i) === 0 || rowOf(i) === SIZE - 1 ? 1 : 0));

// 読みで使う手。増える手は着く先だけで結果が同じなので、1つにまとめる
function moves(cells, me) {
    const list = [];
    for (let to = 0; to < COUNT; to++) {
        if (cells[to] !== 0) continue;
        let gain = 0;
        for (const n of NEAR[to]) if (cells[n] === 3 - me) gain++;
        const near = NEAR[to].find(n => cells[n] === me);
        if (near !== undefined) list.push({ from: near, to, jump: false, order: gain * 2 + 1 });
        for (const from of FAR[to]) if (cells[from] === me) list.push({ from, to, jump: true, order: gain * 2 });
    }
    return list;
}

function make(cells, me, move) {
    const taken = [];
    if (move.jump) cells[move.from] = 0;
    cells[move.to] = me;
    for (const n of NEAR[move.to]) {
        if (cells[n] === 3 - me) {
            cells[n] = me;
            taken.push(n);
        }
    }
    return taken;
}

function unmake(cells, me, move, taken) {
    for (const n of taken) cells[n] = 3 - me;
    cells[move.to] = 0;
    if (move.jump) cells[move.from] = me;
}

// me から見た点
function evaluate(cells, me) {
    let score = 0;
    for (let i = 0; i < COUNT; i++) {
        if (cells[i] <= 0) continue;
        const value = 100 + EDGE[i] * 6;
        score += cells[i] === me ? value : -value;
    }
    return score;
}

// 終わった局面の点（me から見た点）
function finalScore(cells, me) {
    let diff = 0;
    for (let i = 0; i < COUNT; i++) if (cells[i] > 0) diff += cells[i] === me ? 1 : -1;
    return diff === 0 ? 0 : Math.sign(diff) * WIN + diff;
}

function search(cells, me, depth, alpha, beta, plies, budget) {
    budget.nodes--;
    let theirs = 0;
    let empty = false;
    for (let i = 0; i < COUNT; i++) {
        if (cells[i] === 3 - me) theirs++;
        else if (cells[i] === 0) empty = true;
    }
    let mine = 0;
    for (let i = 0; i < COUNT; i++) if (cells[i] === me) mine++;
    if (!mine || !theirs || !empty || plies >= MAX_PLIES) return finalScore(cells, me);
    if (depth <= 0 || budget.nodes <= 0) return evaluate(cells, me);
    const list = moves(cells, me);
    if (!list.length) {
        // 動けないときは相手の番（相手も動けなければ終わり）
        if (!moves(cells, 3 - me).length) return finalScore(cells, me);
        return -search(cells, 3 - me, depth - 1, -beta, -alpha, plies, budget);
    }
    list.sort((a, b) => b.order - a.order);
    let best = -Infinity;
    for (const move of list) {
        const taken = make(cells, me, move);
        const value = -search(cells, 3 - me, depth - 1, -beta, -alpha, plies + 1, budget);
        unmake(cells, me, move, taken);
        if (value > best) best = value;
        if (value > alpha) alpha = value;
        if (alpha >= beta) break;
    }
    return best;
}

const command = (move) => ({ type: 'move', from: move.from, to: move.to });

export function chooseCommand(state, level, seed = 0) {
    const legal = legalCommands(state);
    if (legal.length < 2) return legal[0] ?? null;
    const style = CPU_STYLES[normalizeLevel(level)];
    const random = createRandom(seed);
    const me = state.turn;
    const cells = state.cells.slice();
    const any = () => legal[Math.floor(random() * legal.length)];
    const list = moves(cells, me);
    // 1手だけ見た点
    const shallow = (move, noise) => {
        const taken = make(cells, me, move);
        const value = evaluate(cells, me) + random() * noise;
        unmake(cells, me, move, taken);
        return value;
    };
    const best = (values) => values.reduce((a, b) => (b.value > a.value ? b : a)).move;
    if (style.greedy !== undefined) {
        if (random() >= style.greedy) return any();
        return command(best(list.map(move => ({ move, value: shallow(move, 1) }))));
    }
    if (style.noise !== undefined) {
        if (random() < style.blunder) return any();
        return command(best(list.map(move => ({ move, value: shallow(move, style.noise) }))));
    }
    // つよい：深さを1ずつ増やし、局面の数が尽きたら、読み切れた深さの手にする
    const budget = { nodes: style.nodes };
    let ranked = list.map(move => ({ move, value: shallow(move, 1) })).sort((a, b) => b.value - a.value);
    let chosen = ranked[0].move;
    for (let depth = 2; depth <= style.depth; depth++) {
        let alpha = -Infinity;
        const next = [];
        for (const { move } of ranked) {
            const taken = make(cells, me, move);
            const value = -search(cells, 3 - me, depth - 1, -Infinity, -alpha, state.plies + 1, budget);
            unmake(cells, me, move, taken);
            next.push({ move, value });
            if (value > alpha) {
                alpha = value;
                next.best = move;
            }
            if (budget.nodes <= 0) break;
        }
        if (budget.nodes <= 0) {
            // 途中まででも、前の深さの最善は先に調べてあるので、よりよい手が見つかっていれば使う
            if (next.length > 1 && next.best) chosen = next.best;
            break;
        }
        chosen = next.best ?? chosen;
        ranked = next.sort((a, b) => b.value - a.value);
    }
    return command(chosen);
}

const seedOf = (game) => (game.ply + 1) * 2654435761 + game.current * 97 + game.state.cells.reduce((a, c) => (Math.imul(a, 31) + c + 2) >>> 0, 7);

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current].isCPU;

export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const chosen = chooseCommand(game.state, game.players[seat].cpuLevel, seedOf(game)) ?? game.legal()[0];
    return game.applyCommand(seat, chosen) || game.applyCommand(seat, game.legal()[0]);
}

export function suggest(game, seat) {
    if (game.isOver() || seat !== game.current) return null;
    return chooseCommand(game.state, 'strong', seedOf(game));
}

