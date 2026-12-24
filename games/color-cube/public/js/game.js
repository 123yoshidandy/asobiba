/**
 * 問題（混ぜ方）・手の記録・ヒント（DOM に触れない）
 * 混ぜ方は、大きさ・難しさ・seed だけで決まる
 */

import { createRandom } from './random.js';
import { MOVES, SIZES, solvedColors, applyMoves, applyMove, isSolved, inverse, simplify } from './cube.js';
import { solve } from './solver.js';

export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const normalizeSize = (n) => (SIZES.includes(Number(n)) ? Number(n) : 2);

// 2×2×2 は最短の手数の幅、3×3×3 は混ぜる手の数
export const DEPTH_2 = { easy: [3, 4], normal: [6, 7], strong: [10, 12] };
export const LENGTH_3 = { easy: 4, normal: 8, strong: 25 };

// 同じ面を続けない、length 手の混ぜ方
function walk(random, length) {
    const moves = [];
    while (moves.length < length) {
        const move = MOVES[Math.floor(random() * MOVES.length)];
        if (moves.at(-1)?.[0] !== move[0]) moves.push(move);
    }
    return moves;
}

export function scramble(n, level, seed) {
    const random = createRandom(seed >>> 0);
    if (n === 3) {
        for (;;) {
            const moves = walk(random, LENGTH_3[level]);
            if (!isSolved(applyMoves(solvedColors(3), 3, moves), 3)) return moves;
        }
    }
    const [low, high] = DEPTH_2[level];
    for (;;) {
        const moves = walk(random, level === 'strong' ? 30 : high);
        const shortest = solve(applyMoves(solvedColors(2), 2, moves));
        // 手順を逆にたどると、同じ形を作る最短の混ぜ方になる
        if (shortest.length >= low && shortest.length <= high) return shortest.map(inverse).reverse();
    }
}

export default class Game {
    constructor({ n = 2, level = 'normal', seed = 1 } = {}) {
        this.n = normalizeSize(n);
        this.level = normalizeLevel(level);
        this.seed = seed >>> 0;
        this.scramble = scramble(this.n, this.level, this.seed);
        this.colors = applyMoves(solvedColors(this.n), this.n, this.scramble);
        this.history = [];
        this.commands = [];
        this.hints = 0;
    }

    static replay(options, commands = []) {
        const game = new Game(options);
        for (const command of commands) if (!game.applyCommand(command)) throw new Error('記録を再現できない');
        return game;
    }

    get options() { return { n: this.n, level: this.level, seed: this.seed }; }
    get solved() { return isSolved(this.colors, this.n); }
    get moves() { return this.history.length; }

    // { type: 'turn', move } | { type: 'undo' } | { type: 'hint' }
    applyCommand(command) {
        if (this.solved) return false;
        if (command?.type === 'turn' && MOVES.includes(command.move)) {
            this.history.push(command.move);
            this.colors = applyMove(this.colors, this.n, command.move);
        } else if (command?.type === 'undo' && this.history.length) {
            this.colors = applyMove(this.colors, this.n, inverse(this.history.pop()));
        } else if (command?.type === 'hint') this.hints += 1;
        else return false;
        this.commands.push(command);
        return true;
    }

    // 完成までの手順。2×2×2 は最短、3×3×3 は混ぜた手と回した手を逆にたどる
    solution() {
        if (this.solved) return [];
        if (this.n === 2) return solve(this.colors);
        return simplify([...this.scramble, ...this.history].reverse().map(inverse));
    }

    // 2×2×2 の、始めの形の最短の手数
    par() {
        return this.n === 2 ? solve(applyMoves(solvedColors(2), 2, this.scramble)).length : null;
    }
}
