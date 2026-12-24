/**
 * CPU とヒント。見えない情報はない
 * 飛び取りは強制なので、手を打ったあとは、飛び取りが終わるまで読み進めてから点を付ける
 * やさしい：無作為。ふつう：自分の1手と、その後の強制の飛び取りまで。つよい：相手の返しまで（局面の数で打ち切る）
 */

import { step, legalCommands, allJumps, placements, GOALS, stockOf } from './rules.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

const WIN = 1e6;
export const CPU_STYLES = {
    easy: { win: 0.25 },
    normal: { noise: 90, blunder: 0.15 },
    strong: { noise: 0, width: 80, nodes: 90000 }
};

// 取った玉の価値：勝ちにどれだけ近いか
function worth(cap, goal) {
    const { need, each } = GOALS[goal];
    let best = 0;
    for (let c = 0; c < 3; c++) best = Math.max(best, cap[c] / need[c]);
    const mix = (Math.min(cap[0], each) + Math.min(cap[1], each) + Math.min(cap[2], each)) / (each * 3);
    const near = Math.max(best, mix);
    return near * near * 700 + (best + mix) * 150 + (cap[0] * 14 + cap[1] * 11 + cap[2] * 9);
}

// player（1・2）から見た点
function score(state, player) {
    if (state.over) return state.winner === 0 ? 0 : state.winner === player ? WIN : -WIN;
    return worth(state.cap[player - 1], state.goal) - worth(state.cap[2 - player], state.goal);
}

// 強制の飛び取りを最後まで読んだ点（player から見た点）。budget.nodes を減らす
function settle(state, player, budget, depth = 0) {
    if (state.over || depth > 8) return score(state, player);
    const jumps = allJumps(state);
    if (!jumps.length) return score(state, player);
    const mine = state.turn === player;
    let best = mine ? -Infinity : Infinity;
    for (const jump of jumps) {
        budget.nodes--;
        const value = settle(step(state, jump).state, player, budget, depth + 1);
        best = mine ? Math.max(best, value) : Math.min(best, value);
        if (budget.nodes < 0) break;
    }
    return best;
}

// 相手の返し。alpha 以下になったら打ち切る。全部は読めないので、間引いて調べる
function replyValue(state, player, budget, alpha, random) {
    if (state.over || state.turn === player || allJumps(state).length) return settle(state, player, budget);
    const moves = placements(state);
    let best = Infinity;
    const stride = Math.max(1, Math.floor(moves.length / 700));
    for (let i = Math.floor(random() * stride); i < moves.length; i += stride) {
        budget.nodes--;
        best = Math.min(best, settle(step(state, moves[i]).state, player, budget));
        if (best <= alpha || budget.nodes < 0) break;
    }
    return best === Infinity ? score(state, player) : best;
}

export function chooseCommand(state, level, seed = 0) {
    const legal = legalCommands(state);
    if (legal.length < 2) return legal[0] ?? null;
    const style = CPU_STYLES[normalizeLevel(level)];
    const random = createRandom(seed);
    const player = state.turn;
    const any = () => legal[Math.floor(random() * legal.length)];
    if (style.win !== undefined) {
        // やさしい：色の種類→置き場所の順に選ぶ。すぐ勝てる手も、ときどき取る
        const win = legal.find(c => step(state, c).state.winner === player);
        return win && random() < style.win ? win : any();
    }
    if (style.blunder && random() < style.blunder) return any();
    const budget = { nodes: Infinity };
    const ranked = legal.map((command) => {
        const next = step(state, command).state;
        const base = settle(next, player, budget);
        return { command, next, value: base + random() * (style.noise || 1) };
    }).sort((a, b) => b.value - a.value);
    if (!style.width || ranked[0].value >= WIN) return ranked[0].command;
    budget.nodes = style.nodes;
    let best = ranked[0].command;
    let bestValue = -Infinity;
    for (const entry of ranked.slice(0, style.width)) {
        const value = entry.next.turn === player && !entry.next.over
            ? settle(entry.next, player, budget)
            : replyValue(entry.next, player, budget, bestValue, random) + random() * 0.5;
        if (value > bestValue) {
            bestValue = value;
            best = entry.command;
        }
        if (budget.nodes < 0) break;
    }
    return best;
}

const seedOf = (game) => (game.ply + 1) * 2654435761 + game.current * 97 + stockOf(game.state).reduce((a, b) => a * 31 + b, 7);

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current].isCPU;

export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const command = chooseCommand(game.state, game.players[seat].cpuLevel, seedOf(game)) ?? game.legal()[0];
    return game.applyCommand(seat, command) || game.applyCommand(seat, game.legal()[0]);
}

export function suggest(game, seat) {
    if (game.isOver() || seat !== game.current) return null;
    return chooseCommand(game.state, 'strong', seedOf(game));
}
