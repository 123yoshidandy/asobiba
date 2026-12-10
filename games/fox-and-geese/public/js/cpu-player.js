/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・動かせる手。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。取った数・きつねの広がり・前進で評価し、深さと節の数で打ち切る。時間は使わない）
 * - やさしい：ほとんど動かせる手からの無作為（読まない）。15% だけ1手読みで指す。きつねは、取れるなら取る
 * - ふつう：2手読み。評価に迷いを足す
 * - つよい：深さ6まで深めながら読む（節の数に上限）。迷いなし
 * がちょうは、前へ進まない手が STALL_LIMIT 回続くと負けなので、その回数になる手は避け、近づくと前進を優先する
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN } from './engine.js';
import { sideOfSeat, FOX_SIDE, GEESE_SIDE, STALL_LIMIT } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, noise: 60, sensible: 0.15 },
    normal: { depth: 2, noise: 40 },
    strong: { depth: 6, noise: 0, exact: false, nodeLimit: 150000 }
};
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

const sideOf = (view) => sideOfSeat(view.current, view.foxSeat ?? 0);

// 読んだ手の点。がちょうが前へ進まず、STALL_LIMIT 回目になる手は負け、近いときは前進を少し優先する
function adjust(view, side, scored) {
    if (side !== GEESE_SIDE) return scored;
    const stall = view.stall ?? 0;
    return scored.map(item => {
        if (item.fwd || item.caps) return item;
        if (stall + 1 >= STALL_LIMIT) return { ...item, score: -WIN };
        if (stall >= STALL_LIMIT - 4) return { ...item, score: item.score - 60 };
        return item;
    });
}

export function think(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const side = sideOf(view);
    const result = analyze(view.board, view.variant, side, { depth: opt.depth, exact: opt.exact ?? true, nodeLimit: opt.nodeLimit ?? Infinity });
    result.scored = adjust(view, side, result.scored);
    return result;
}

// 動かす手 { path }（なければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (!view.moves?.length) return null;
    const side = sideOf(view);
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、動かせる手から無作為に選ぶ。ただしきつねは、取れる手があれば最多の手を打つ。がちょうは負けになる手を避ける
        let pool = view.moves;
        if (side === FOX_SIDE) {
            const most = Math.max(...pool.map(m => m.capture));
            if (most > 0) pool = pool.filter(m => m.capture === most);
        } else if ((view.stall ?? 0) + 1 >= STALL_LIMIT) {
            const fwd = pool.filter(m => m.fwd || m.capture);
            if (fwd.length) pool = fwd;
        }
        const m = pool[Math.floor(random() * pool.length)];
        return { path: [...m.path] };
    }
    const { scored } = think(view, level);
    if (!scored.length) return { path: [...view.moves[0].path] };
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ path, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (value > bestScore) {
            bestScore = value;
            best = { path: [...path] };
        }
    });
    return best;
}

export function decide(view, level = 'normal') {
    const move = chooseMove(view, level);
    return move ? { type: 'move', path: move.path } : null;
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
    return fallback !== undefined && game.applyCommand(seat, { type: 'move', path: fallback.path });
}
