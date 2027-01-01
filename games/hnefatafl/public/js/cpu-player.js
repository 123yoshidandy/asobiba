/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・動かせる手・最近の局面の印。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。駒の数・王の自由度・角への道・包囲で評価し、深さと節の数で打ち切る。時間は使わない）
 * - やさしい：ほとんど動かせる手からの無作為（読まない）。1割強だけ、1手読みで指す。1手で勝てるなら勝つ
 * - ふつう：2手読み（自分・相手）。評価に迷いを足す
 * - つよい：深さ6まで深めながら読む（節は 45万まで。9×9・7×7 は 67.5万）。王が角へ向かう道は、ふさぐ手だけを延長して読む。迷いなし
 * 同じ局面の繰り返し（3回で引き分け）は、勝っているときには避け、負けているときには狙う
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, boardAfter, WIN } from './engine.js';
import { positionHash, sideOfSeat, otherSide } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, noise: 60, sensible: 0.04 },
    // slip：読みの点を使わず、相手にすぐ勝たれない手から無作為に指す割合（陣営ごと。1 攻め手・2 守り手）
    normal: { depth: 2, noise: 35, slip: { 1: 0.4, 2: 0.8 } },
    strong: { depth: 6, noise: 0, exact: false, nodeLimit: 450000 }
};
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

const sideOf = (view) => sideOfSeat(view.current, view.attackerSeat ?? 0);

export function think(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const nodeLimit = opt.nodeLimit ? (view.size < 11 ? Math.round(opt.nodeLimit * 1.5) : opt.nodeLimit) : Infinity;
    const side = sideOf(view);
    const result = analyze(view.board, view.size, side, { depth: opt.depth, exact: opt.exact ?? true, nodeLimit, unarmed: view.unarmed === true });
    // 同じ局面の繰り返し：すでに1回出た局面へ戻る手は少し減点。3回目になる手（引き分け）は 0 点（勝っていれば損、負けていれば得）
    const seen = new Map();
    (view.recent ?? []).forEach(h => seen.set(h, (seen.get(h) ?? 0) + 1));
    if (seen.size) {
        const next = otherSide(side);
        result.scored.forEach(item => {
            if (Math.abs(item.score) > WIN / 2 && item.score > 0) return;
            const hash = positionHash(boardAfter(view.board, view.size, item.from, item.to, view.unarmed === true), next);
            const count = seen.get(hash) ?? 0;
            if (count >= 2) item.score = 0;
            else if (count === 1) item.score -= 25;
        });
    }
    return result;
}

// 見落とし：すぐ勝てる手がなければ、ときどき読みの点を使わず、すぐには負けない手から無作為に選ぶ（外れなら null）
function slipMove(scored, rate, random) {
    if (!rate || scored.some(s => s.score > WIN / 2) || random() >= rate) return null;
    const safe = scored.filter(s => s.score > -WIN / 2);
    return safe.length ? safe[Math.floor(random() * safe.length)] : null;
}

// 動かす手 { from, to }（なければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (!view.moves?.length) return null;
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、動かせる手から無作為に選ぶ。ただし1手で勝てる手があれば打つ
        const { scored } = analyze(view.board, view.size, sideOf(view), { depth: 0, exact: false, unarmed: view.unarmed === true });
        const win = scored.find(s => s.score >= WIN);
        if (win) return { from: win.from, to: win.to };
        const m = view.moves[Math.floor(random() * view.moves.length)];
        return { from: m.from, to: m.to };
    }
    const { scored } = think(view, level);
    if (!scored.length) return { from: view.moves[0].from, to: view.moves[0].to };
    const slipped = slipMove(scored, opt.slip?.[sideOf(view)], random);
    if (slipped) return { from: slipped.from, to: slipped.to };
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ from, to, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (value > bestScore) {
            bestScore = value;
            best = { from, to };
        }
    });
    return best;
}

export function decide(view, level = 'normal') {
    const move = chooseMove(view, level);
    return move ? { type: 'move', from: move.from, to: move.to } : null;
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = view.moves[0];
    return fallback !== undefined && game.applyCommand(seat, { type: 'move', from: fallback.from, to: fallback.to });
}
