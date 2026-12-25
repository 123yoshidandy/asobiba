/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。深さと局面の数で打ち切り、時間は使わない）
 * - やさしい：自分の4つ目は必ず置く。ほかは、ほとんど合法な列からの無作為（読まない）。1割強だけ、2手読み（すぐ勝てる手と、すぐ負ける手は分かる）に点の大きな迷いを足して指す
 * - ふつう：4手読み。残り6マスから読み切る。ただし見落としがある（自分の4つ目は必ず置く。相手の4つ目はときどき止めそこなう。
 *   ほかの場面でも、ときどき読まずに、すぐには負けない列から無作為に選ぶ）
 * - つよい：必ず6手、局面の上限まで深く（10手まで）。残り12マスから読み切る
 * 3人（three）は別の読み（three.js）
 * ミゼール（4つ並べたら負け）は、同じ強さのまま、読みの勝ち負けと見立てを反転する（engine.js）
 * 下から抜ける（pop）は、抜く手も含めて別に読む（analyzePop）。勝てる手は必ず指す。ふつうは、ときどき読まずに、すぐには負けない手を選ぶ
 * 局面の上限は、スマホで1手1秒ほどに収まるように決めた（README に測った値を書く）
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, analyzePop, analyzeSides, WIN } from './engine.js';
import { chooseColumn } from './three.js';
import { colorOf, colorFor, applyDrop, winLineAt, legalColumns, canPop, popColumn, lineOf } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 2, exact: 0, noise: 60, margin: Infinity },
    // slip：読まずに無作為に選ぶ割合。block：相手の4つ目を止める割合
    normal: { depth: 4, exact: 6, noise: 0.5, slip: 0.5, block: 0.85 },
    strong: { depth: 6, maxDepth: 14, nodeLimit: 1000000, exact: 14, exactLimit: 1500000 }
};
// やさしいが、無作為ではなく読んで指す割合
const EASY_SENSIBLE = 0.12;
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.turnSeat()]?.isCPU;

export function think(view, level = 'normal') {
    const opt = LEVELS[normalizeLevel(level)];
    return analyze(view.board, colorOf(view.current, view.redSeat ?? 0), view.misere ? { ...opt, misere: true } : opt);
}

// その列に color のコマを落とすと4つ並ぶか
const completes = (board, col, color) => {
    const drop = applyDrop(board, col, color);
    return Boolean(drop && winLineAt(drop.board, drop.sq));
};

// その列に落とした直後に、相手がすぐ4つ並べられるか
const givesWin = (board, col, color) => {
    const drop = applyDrop(board, col, color);
    return Boolean(drop) && legalColumns(drop.board).some(c => completes(drop.board, c, 3 - color));
};

// 見落とし：読まずに指す列（読んで指すときは null）。すぐには負けない列を選ぶ
function slipMove(view, opt, random) {
    const color = colorOf(view.current, view.redSeat ?? 0);
    const columns = view.moves ?? [];
    let pool;
    if (view.misere) {
        if (random() >= opt.slip) return null;
        pool = columns.filter(c => !completes(view.board, c, color));
    } else {
        const threats = columns.filter(c => completes(view.board, c, 3 - color));
        if (threats.length) {
            if (random() < opt.block) return null;
            pool = columns.filter(c => !threats.includes(c));
        } else {
            if (random() >= opt.slip) return null;
            pool = columns.filter(c => !givesWin(view.board, c, color));
        }
    }
    return pool.length ? pool[Math.floor(random() * pool.length)] : null;
}

export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    // 自分の4つ目は、どの強さでも必ず置く（ミゼールでは負けになるので、読みに任せる）
    if (!view.misere && view.moves?.length) {
        const color = colorOf(view.current, view.redSeat ?? 0);
        const win = view.moves.find(c => completes(view.board, c, color));
        if (win !== undefined) return win;
    }
    if (level === 'easy' && view.moves?.length && random() >= EASY_SENSIBLE) {
        // 読まずに、落とせる列から無作為に選ぶ
        return view.moves[Math.floor(random() * view.moves.length)];
    }
    if (opt.slip) {
        const col = slipMove(view, opt, random);
        if (col !== null) return col;
    }
    const { scored } = think(view, level);
    if (!scored.length) return null;
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ col, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0.5));
        if (value > bestScore) {
            bestScore = value;
            best = col;
        }
    });
    return best;
}

// 下から抜けるときの読みの深さと、見落としの割合
export const POP_LEVELS = {
    easy: { depth: 2, noise: 60 },
    normal: { depth: 3, noise: 0.5, slip: 0.35 },
    strong: { depth: 5, maxDepth: 10, nodeLimit: 150000, noise: 0.5 }
};

// その手を指した直後の結果。勝てば 1、相手の勝ちになれば -1、ほかは 0
function popOutcome(view, command, color) {
    const next = command.type === 'pop' ? popColumn(view.board, command.col) : applyDrop(view.board, command.col, color).board;
    if (lineOf(next, color)) return 1;
    return lineOf(next, 3 - color) ? -1 : 0;
}

function decidePop(view, level) {
    const opt = POP_LEVELS[level];
    const random = cpuRandom(view);
    const color = colorOf(view.current, view.redSeat ?? 0);
    const commands = [
        ...view.moves.map(col => ({ type: 'drop', col })),
        ...view.pops.filter(col => canPop(view.board, col, color)).map(col => ({ type: 'pop', col }))
    ];
    if (!commands.length) return null;
    const pick = (list) => list[Math.floor(random() * list.length)];
    const win = commands.find(c => popOutcome(view, c, color) === 1);
    if (win) return win;
    if (level === 'easy' && random() >= EASY_SENSIBLE) return pick(commands);
    if (opt.slip && random() < opt.slip) {
        const safe = commands.filter(c => popOutcome(view, c, color) === 0);
        if (safe.length) return pick(safe);
    }
    const sides = { [color]: view.current, [3 - color]: 1 - view.current };
    const { scored } = analyzePop(view.board, color, { ...opt, seen: view.seen, sides });
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ col, pop, score }) => {
        const value = score + (Math.abs(score) > WIN / 2 ? 0 : random() * opt.noise);
        if (value > bestScore) {
            bestScore = value;
            best = { type: pop ? 'pop' : 'drop', col };
        }
    });
    return best;
}

// 四方からの読みの深さと、見落としの割合
export const SIDE_LEVELS = {
    easy: { depth: 1, noise: 60 },
    normal: { depth: 2, noise: 0.5, slip: 0.35 },
    strong: { depth: 3, maxDepth: 8, nodeLimit: 120000, noise: 0.5 }
};

function decideSides(view, level) {
    const opt = SIDE_LEVELS[level];
    const random = cpuRandom(view);
    const color = colorOf(view.current, view.redSeat ?? 0);
    if (!view.pushes.length) return null;
    const pick = (list) => list[Math.floor(random() * list.length)];
    const command = (sq) => {
        const { side, line } = view.pushes.find(p => p.sq === sq);
        return { type: 'push', side, line };
    };
    const squares = [...new Set(view.pushes.map(p => p.sq))];
    const lineWith = (sq, c) => {
        const next = [...view.board];
        next[sq] = c;
        return Boolean(winLineAt(next, sq));
    };
    const win = squares.find(sq => lineWith(sq, color));
    if (win !== undefined) return command(win);
    if (level === 'easy' && random() >= EASY_SENSIBLE) return command(pick(squares));
    if (opt.slip && random() < opt.slip) {
        const block = squares.filter(sq => lineWith(sq, 3 - color));
        return command(pick(block.length ? block : squares));
    }
    const { scored } = analyzeSides(view.board, color, opt);
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ sq, score }) => {
        const value = score + (Math.abs(score) > WIN / 2 ? 0 : random() * opt.noise);
        if (value > bestScore) {
            bestScore = value;
            best = sq;
        }
    });
    return command(best);
}

export function decide(view, level = 'normal') {
    if (view.three) {
        const col = chooseColumn(view.board, view.cols, view.rows, colorFor(view.current, view.redSeat, true), normalizeLevel(level), cpuRandom(view));
        return col === null ? null : { type: 'drop', col };
    }
    if (view.sides) return decideSides(view, normalizeLevel(level));
    if (view.pop) return decidePop(view, normalizeLevel(level));
    const col = chooseMove(view, level);
    return col === null ? null : { type: 'drop', col };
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
    const fallback = view.pushes?.length ? { type: 'push', side: view.pushes[0].side, line: view.pushes[0].line } : view.moves[0] !== undefined ? { type: 'drop', col: view.moves[0] } : view.pops?.length ? { type: 'pop', col: view.pops[0] } : null;
    return fallback !== null && game.applyCommand(seat, fallback);
}
