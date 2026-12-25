/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・動かせる動き・連続して取る途中の状態。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。1番を単位に、駒の数の差・位置・取れる形で評価し、深さと節の数で打ち切る。時間は使わない）
 * - やさしい：ほとんど動かせる動きからの無作為（読まない）。15% だけ1番読みで指す。連続して取る途中では、半々で止める
 * - ふつう：2番読み。評価に迷いを足す
 * - つよい：深さ5まで深めながら読む（節の数に上限）。迷いなし
 * 操作は1つずつ（move か stop）。連続して取る途中でも、そのつどその局面から最善の番を読み直し、その最初の動きを指す
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN } from './engine.js';
import { sideOfSeat } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, noise: 60, sensible: 0.15 },
    // slip：読みの良し悪しを使わず、負けが決まらない手から無作為に選ぶ割合
    normal: { depth: 2, noise: 35, slip: 0.75 },
    strong: { depth: 5, noise: 0, exact: false, nodeLimit: 150000 }
};
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.steps + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

const sideOf = (view) => sideOfSeat(view.current, view.whiteSeat ?? 0);

const moveCommand = (m) => ({ type: 'move', from: m.from, to: m.to, kind: m.kind });

export function think(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    return analyze(view.board, sideOf(view), view.chain, { depth: opt.depth, exact: opt.exact ?? true, nodeLimit: opt.nodeLimit ?? Infinity, vela: Boolean(view.vela) });
}

// 次の操作 { type: 'move', from, to, kind } か { type: 'stop' }（打てなければ null）
export function decide(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    if (!view.moves?.length) return null;
    const random = cpuRandom(view);
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、動かせる動きから無作為に選ぶ。連続して取る途中なら、半々で止める
        if (view.canStop && random() < 0.5) return { type: 'stop' };
        return moveCommand(view.moves[Math.floor(random() * view.moves.length)]);
    }
    const { scored } = think(view, level);
    if (!scored.length) return moveCommand(view.moves[0]);
    // 見落とし。勝ちが読めたときは、読みに任せる
    if (opt.slip && !scored.some(s => s.score > WIN / 2) && random() < opt.slip) {
        const safe = scored.filter(s => s.score > -WIN / 2);
        if (safe.length) {
            const pick = safe[Math.floor(random() * safe.length)];
            return pick.steps.length ? moveCommand(pick.steps[0]) : { type: 'stop' };
        }
    }
    let best = null;
    let bestScore = -Infinity;
    for (const item of scored) {
        const decided = Math.abs(item.score) > WIN / 2;
        const value = item.score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (value > bestScore) {
            bestScore = value;
            best = item;
        }
    }
    if (!best.steps.length) return { type: 'stop' };
    return moveCommand(best.steps[0]);
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    const view = createGameView(game, seat);
    // おすすめは強さに関係なく同じ手にするため、迷いなしで読む
    return decide(view, 'strong');
}

// CPU の番なら1つ操作する。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = view.moves[0];
    return fallback !== undefined && game.applyCommand(seat, moveCommand(fallback));
}
