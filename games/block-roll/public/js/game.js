/**
 * 直方体（1×1×2）を転がして、穴に立てて落とすパズルのルール（DOM に触れない）
 * 面の文字：' ' 何もない、'#' 床、'S' はじめの位置、'G' 穴、'x' 薄い床（立つと落ちる）
 *   'a' 'b' 軽いスイッチ（どこが触れても切り替わる）、'A' 'B' 重いスイッチ（立って乗ると切り替わる）
 *   '1' '2' 橋（はじめは無い。'1' は a・A、'2' は b・B で出たり消えたりする）
 */

import { LEVELS } from './levels.js';
import { solve } from './solver.js';

export const DIFFICULTIES = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const DIRS = ['U', 'D', 'L', 'R'];
export const DIR_LABELS = { U: '奥', D: '手前', L: '左', R: '右' };

export const normalizeLevel = (value) => (DIFFICULTIES.includes(value) ? value : 'normal');
export const normalizeStage = (level, value) => (Number.isInteger(value) && value >= 0 && value < LEVELS[level].length ? value : 0);
export const stageCount = (level) => LEVELS[level].length;

export function parseBoard(rows) {
    const width = Math.max(...rows.map((r) => r.length));
    const cells = rows.map((r) => r.padEnd(width, ' '));
    let start = null;
    cells.forEach((row, y) => { const x = row.indexOf('S'); if (x >= 0) start = { x, y }; });
    return { width, height: cells.length, cells, start };
}

export const tileAt = (board, x, y) => board.cells[y]?.[x] ?? ' ';
export const isBridge = (tile) => tile === '1' || tile === '2';
const groupBit = (ch) => (ch === 'a' || ch === 'A' || ch === '1' ? 1 : 2);

// o：0 立っている、1 横に寝ている（x と x+1）、2 縦に寝ている（y と y+1）
export const startState = (board) => ({ x: board.start.x, y: board.start.y, o: 0, bridges: 0 });
export const cellsOf = ({ x, y, o }) => (o === 0 ? [[x, y]] : o === 1 ? [[x, y], [x + 1, y]] : [[x, y], [x, y + 1]]);

function moved({ x, y, o }, dir) {
    if (o === 0) {
        if (dir === 'L') return { x: x - 2, y, o: 1 };
        if (dir === 'R') return { x: x + 1, y, o: 1 };
        return { x, y: dir === 'U' ? y - 2 : y + 1, o: 2 };
    }
    if (o === 1) {
        if (dir === 'L') return { x: x - 1, y, o: 0 };
        if (dir === 'R') return { x: x + 2, y, o: 0 };
        return { x, y: dir === 'U' ? y - 1 : y + 1, o: 1 };
    }
    if (dir === 'U') return { x, y: y - 1, o: 0 };
    if (dir === 'D') return { x, y: y + 2, o: 0 };
    return { x: dir === 'L' ? x - 1 : x + 1, y, o: 2 };
}

const supported = (board, cells, bridges) => cells.every(([x, y]) => {
    const tile = tileAt(board, x, y);
    if (tile === ' ') return false;
    return !isBridge(tile) || Boolean(bridges & groupBit(tile));
});

// 1回転がす。{ state, fell, win }。落ちたときの state は、落ちる先の位置
export function roll(board, state, dir) {
    const next = { ...moved(state, dir), bridges: state.bridges };
    const cells = cellsOf(next);
    if (!supported(board, cells, next.bridges) || (next.o === 0 && tileAt(board, next.x, next.y) === 'x')) {
        return { state: next, fell: true, win: false };
    }
    for (const [x, y] of cells) {
        const tile = tileAt(board, x, y);
        if (tile === 'a' || tile === 'b' || (next.o === 0 && (tile === 'A' || tile === 'B'))) next.bridges ^= groupBit(tile);
    }
    // 乗っている橋が消えたら落ちる
    if (!supported(board, cells, next.bridges)) return { state: next, fell: true, win: false };
    return { state: next, fell: false, win: next.o === 0 && tileAt(board, next.x, next.y) === 'G' };
}

export default class Game {
    constructor({ level = 'normal', stage = 0 } = {}) {
        const difficulty = normalizeLevel(level);
        this.options = { level: difficulty, stage: normalizeStage(difficulty, stage) };
        this.data = LEVELS[difficulty][this.options.stage];
        this.board = parseBoard(this.data.rows);
        this.commands = [];
        this.reset();
    }

    reset() {
        this.state = startState(this.board);
        this.history = [];   // 戻るための、前の状態と向き
        this.falls = 0;
        this.hints = 0;
        this.solved = false;
    }

    get moves() { return this.history.length; }
    get level() { return this.options.level; }
    get stage() { return this.options.stage; }
    get par() { return this.data.par; }

    // 戻り値：受け付けたら { fell, from, to, dir }、断ったら null
    applyCommand(command) {
        if (this.solved) return null;
        const { type, dir } = command ?? {};
        let result = null;
        if (type === 'move' && DIRS.includes(dir)) {
            const from = this.state;
            const next = roll(this.board, from, dir);
            if (next.fell) this.falls += 1;
            else {
                this.history.push({ state: from, dir });
                this.state = next.state;
                this.solved = next.win;
            }
            result = { fell: next.fell, from, to: next.state, dir };
        } else if (type === 'undo' && this.history.length) {
            const last = this.history.pop();
            result = { fell: false, from: this.state, to: last.state };
            this.state = last.state;
        } else if (type === 'restart' && (this.history.length || this.falls)) {
            const hints = this.hints;
            this.reset();
            this.hints = hints;
            result = { fell: false, to: this.state };
        } else if (type === 'hint') {
            this.hints += 1;
            result = { fell: false };
        }
        if (result) this.commands.push(dir ? { type, dir } : { type });
        return result;
    }

    // ここから穴に入れる、いちばん短い手順（もうできなければ null）
    solution() { return solve(this.board, this.state); }

    static replay(options, commands) {
        const game = new Game(options);
        for (const command of commands) if (!game.applyCommand(command)) throw new Error('記録を再現できません');
        return game;
    }
}
