/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。深さと局面の数で打ち切り、時間は使わない）
 * - やさしい：ほとんど合法手からの無作為（読まない）。1割強だけ、2手読み（相手を全部返す手と、全部返される手は分かる）に点の大きな迷いを足して指す
 * - ふつう：3手読み。残り8マスから読み切る。ただし見落としがある（ときどき読まずに、角を渡さない手から無作為に選ぶ。
 *   角が取れるとき・相手の石をすべて返せるときは、読みに任せる）
 * - つよい：必ず5手、局面の上限まで深く（10手まで）。残り15マスから読み切る
 * ミゼール（少ない方が勝ち）は、同じ強さのまま、読みの勝ち負けと見立てを反転する（engine.js）
 * 旧い保存の強さ（expert・hard）は normalizeLevel で つよい に読み替える
 * 局面の上限は、スマホで1手1秒ほどに収まるように決めた（README に測った値を書く）
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN } from './engine.js';
import { chooseCard } from './ai-special.js';
import { chooseNumbers } from './numbers.js';
import { withShields } from './special.js';
import { chooseThree } from './three.js';
import { colorOf, applyMove, legalMoves, cornersOfBoard, other } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 2, exact: 0, noise: 60, margin: Infinity },
    // slip：読まずに無作為に選ぶ割合
    normal: { depth: 3, exact: 8, slip: 0.35 },
    strong: { depth: 5, maxDepth: 10, nodeLimit: 200000, exact: 15, exactLimit: 1000000 }
};
// やさしいが、無作為ではなく読んで指す割合
const EASY_SENSIBLE = 0.12;
// 旧い強さの id（保存した設定・遊びかけの対局・部屋の保存）を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.turnSeat()]?.isCPU;

export function think(view, level = 'normal') {
    const opt = LEVELS[normalizeLevel(level)];
    return analyze(withShields(view.board, view.shields), colorOf(view.current, view.blackSeat ?? 0), { ...opt, ...(view.misere ? { misere: true } : {}), ...(view.gravity ? { gravity: true } : {}) });
}

// 見落とし：読まずに指すマス（読んで指すときは null）
function slipMove(view, opt, random) {
    const moves = view.moves ?? [];
    if (!moves.length) return null;
    const color = colorOf(view.current, view.blackSeat ?? 0);
    const corners = cornersOfBoard(view.board);
    // 角が取れるときは、読んで指す
    if (!view.misere && moves.some(sq => corners.includes(sq))) return null;
    const current = withShields(view.board, view.shields);
    const boards = moves.map(sq => [sq, applyMove(current, sq, color).board]);
    // 相手の石をすべて返せる手があるときも、読んで指す（ふつうは勝ち、ミゼールは避ける）
    if (boards.some(([, b]) => !b.includes(other(color)))) return null;
    if (random() >= opt.slip) return null;
    // 角を渡す手と、次に自分の石がすべて返される手は、選ばない
    const safe = boards.filter(([, b]) => legalMoves(b, other(color), view.gravity).every(reply =>
        (view.misere || !corners.includes(reply)) && applyMove(b, reply, other(color)).board.includes(color)));
    return safe.length ? safe[Math.floor(random() * safe.length)][0] : null;
}

export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (level === 'easy' && view.moves?.length && random() >= EASY_SENSIBLE) {
        // 読まずに、合法手から無作為に選ぶ
        return view.moves[Math.floor(random() * view.moves.length)];
    }
    if (opt.slip) {
        const sq = slipMove(view, opt, random);
        if (sq !== null) return sq;
    }
    // 1回休みで続けて打つ手は角に置けないので、置けるマスに絞る
    const scored = think(view, level).scored.filter(x => !view.moves || view.moves.includes(x.sq));
    if (!scored.length) return null;
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ sq, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0.5));
        if (value > bestScore) {
            bestScore = value;
            best = sq;
        }
    });
    return best;
}

export function decide(view, level = 'normal') {
    if (view.three) {
        const to = chooseThree(view, normalizeLevel(level), cpuRandom(view));
        return to === null ? null : { type: 'move', sq: to };
    }
    if (view.numbers) {
        const to = chooseNumbers(view, normalizeLevel(level), cpuRandom(view));
        return to === null ? null : { type: 'move', sq: to };
    }
    const card = chooseCard(view, normalizeLevel(level), cpuRandom(view));
    if (card) return card;
    const sq = chooseMove(view, level);
    return sq === null ? null : { type: 'move', sq };
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.turnSeat() !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.turnSeat();
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = view.moves[0];
    return fallback !== undefined && game.applyCommand(seat, { type: 'move', sq: fallback });
}
