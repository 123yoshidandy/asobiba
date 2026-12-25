/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビューだけを見て決める。乱数はビューから作る
 *
 * 強さ（読みは engine.js。深さか局面の数で打ち切る。時間は使わない）
 * - やさしい：ほとんど指せる手からの無作為。1割弱（8%）だけ、1手読みで指す
 * - ふつう：2手読み。小さな迷いと、ときどきの見落とし
 * - つよい：探索する局面の数を決めて、深さを増やしながら読む。迷いなし
 * 馬と象の並びは、どの強さも無作為に選ぶ。王の向かい合いは、点で勝っていて指す手がよくなければ受ける
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN, MATE } from './engine.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';
import { FORMATIONS } from './rules.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, noise: 40, sensible: 0.08 },
    normal: { depth: 2, noise: 10, slip: 0.3 },
    strong: { nodes: 150000, maxDepth: 8, noise: 0 }
};
export const normalizeLevel = createNormalizeLevel();

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((p, i) => { if (p) seed = Math.imul(seed ^ (p * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

// 引き分けの提案の間は、答える側の番
export const isCpuTurn = (game) => !game.isOver() && game.players[game.actors()[0]]?.isCPU;

// 引き分けの提案を受けるか。view は、提案した側の番の局面。序盤は受けない。
// 提案した側の形勢が、互角（DRAW_MARGIN 以内の不利まで。卒が20）か良いとき＝CPU が互角か不利なときに受ける
export const DRAW_MIN_PLY = 40;
export const DRAW_MARGIN = 20;
export function wantsDraw(view) {
    if (view.ply < DRAW_MIN_PLY) return false;
    const { scored } = analyze(view.board, sideOfView(view), { depth: 2 });
    return scored.length > 0 && Math.max(...scored.map(s => s.score)) >= -DRAW_MARGIN;
}

const sideOfView = (view) => (view.current === view.choSeat ? 0 : 1);
const moveOf = ({ from, to }) => ({ type: 'move', from, to });

// 指す操作（なければ null）。seen(board, side)：その局面が、ここまでに何回出たか。slip: false で見落としをしない
export function decide(view, level = 'normal', seen = null, { slip = true } = {}) {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (view.phase === 'setup') return { type: 'setup', formation: Math.floor(random() * FORMATIONS.length) };
    const side = sideOfView(view);
    const lead = view.points[side] > view.points[1 - side];
    if (!view.moves?.length) return view.canPass ? { type: 'pass' } : null;
    if (level === 'easy' && random() >= opt.sensible) {
        if (view.bikjang && lead) return { type: 'pass' };
        return moveOf(view.moves[Math.floor(random() * view.moves.length)]);
    }
    const { scored } = analyze(view.board, side, opt.nodes ? { nodes: opt.nodes, maxDepth: opt.maxDepth } : { depth: opt.depth });
    if (!scored.length) return moveOf(view.moves[0]);
    if (slip && opt.slip && !scored.some(s => s.score > WIN / 2) && random() < opt.slip) {
        const safe = scored.filter(s => s.score > -WIN / 2);
        if (safe.length) return moveOf(safe[Math.floor(random() * safe.length)]);
    }
    let best = null;
    let bestScore = -Infinity;
    for (const { from, to, score } of scored) {
        const decided = Math.abs(score) > WIN / 2;
        let value = score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (seen && !decided) {
            const after = [...view.board];
            after[to] = after[from];
            after[from] = 0;
            const count = seen(after, 1 - side);
            // 3回目になると点の勝負：点で勝っていればよい、負けていれば避ける
            if (count >= 2) value = lead ? 300 : -300;
            else if (count === 1) value -= 8;
        }
        if (value > bestScore) {
            bestScore = value;
            best = { from, to };
        }
    }
    // 向かい合い：点で勝っていて、詰みが読めていなければ受ける
    if (view.bikjang && lead && bestScore < MATE - 100) return { type: 'pass' };
    return moveOf(best);
}

// 人の席のおすすめ。CPU（つよい）と同じ読み
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong', (board, side) => game.countOf(board, side));
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    // 引き分けの提案には、形勢を見て答える
    if (game.drawOffer !== null) {
        const seat = game.actors()[0];
        return game.applyCommand(seat, { type: wantsDraw(createGameView(game, seat)) ? 'acceptDraw' : 'declineDraw' });
    }
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal', (board, side) => game.countOf(board, side));
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = view.moves[0];
    return fallback !== undefined && game.applyCommand(seat, moveOf(fallback));
}
