/**
 * 5ますの形を枠に詰めるパズルのルール（DOM に触れない）
 * 置いた形は { o（向き）, x, y（左上） }。穴と、ほかの形には重ねられない
 */

import { ORIENTATIONS } from './shapes.js';
import { PUZZLES } from './puzzles.js';

export const DIFFICULTIES = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
export const normalizeLevel = (value) => (DIFFICULTIES.includes(value) ? value : 'normal');
export const stageCount = (level) => PUZZLES[level].length;
export const normalizeStage = (level, value) => (Number.isInteger(value) && value >= 0 && value < stageCount(level) ? value : 0);
export const puzzleName = (p) => `${p.width}×${p.height}${p.holes.length ? ' 穴あき' : ''}（${p.pieces.length}片）`;

export default class Game {
    constructor({ level = 'normal', stage = 0 } = {}) {
        const difficulty = normalizeLevel(level);
        this.options = { level: difficulty, stage: normalizeStage(difficulty, stage) };
        this.puzzle = PUZZLES[difficulty][this.options.stage];
        this.holes = new Set(this.puzzle.holes);
        this.commands = [];
        this.placed = {};
        this.history = [];
        this.hints = 0;
    }

    get level() { return this.options.level; }
    get stage() { return this.options.stage; }
    get solved() { return Object.keys(this.placed).length === this.puzzle.pieces.length; }

    // 置いたときのます番号（はみ出し・重なりがあれば null）
    cellsFor(piece, o, x, y) {
        const shape = ORIENTATIONS[piece]?.[o];
        if (!shape || !this.puzzle.pieces.includes(piece) || !Number.isInteger(x) || !Number.isInteger(y)) return null;
        const { width, height } = this.puzzle;
        const owner = this.owners();
        const cells = [];
        for (const [cx, cy] of shape) {
            const px = x + cx;
            const py = y + cy;
            const at = py * width + px;
            if (px < 0 || px >= width || py < 0 || py >= height || this.holes.has(at)) return null;
            if (owner.has(at) && owner.get(at) !== piece) return null;
            cells.push(at);
        }
        return cells;
    }

    // ます番号 → そこにある形
    owners() {
        const owner = new Map();
        for (const [piece, { o, x, y }] of Object.entries(this.placed)) {
            for (const [cx, cy] of ORIENTATIONS[piece][o]) owner.set((y + cy) * this.puzzle.width + x + cx, piece);
        }
        return owner;
    }

    // at のますを覆うように置ける場所（形の上のますから順に試す）
    fitAt(piece, o, at) {
        const { width } = this.puzzle;
        for (const [cx, cy] of ORIENTATIONS[piece][o]) {
            const x = (at % width) - cx;
            const y = Math.floor(at / width) - cy;
            if (this.cellsFor(piece, o, x, y)) return { x, y };
        }
        return null;
    }

    applyCommand(command) {
        if (this.solved) return false;
        const { type, piece, o, x, y } = command ?? {};
        const before = { ...this.placed };
        let saved = { type };
        if (type === 'place') {
            if (!this.cellsFor(piece, o, x, y)) return false;
            this.history.push(before);
            this.placed = { ...before, [piece]: { o, x, y } };
            saved = { type, piece, o, x, y };
        } else if (type === 'remove') {
            if (!this.placed[piece]) return false;
            this.history.push(before);
            delete this.placed[piece];
            saved = { type, piece };
        } else if (type === 'clear') {
            if (!Object.keys(before).length) return false;
            this.history.push(before);
            this.placed = {};
        } else if (type === 'undo') {
            if (!this.history.length) return false;
            this.placed = this.history.pop();
        } else if (type === 'hint') {
            this.hints += 1;
        } else {
            return false;
        }
        this.commands.push(saved);
        return true;
    }

    // ヒントの探索に渡すもの：埋まっているますと、残りの形
    searchArgs() {
        const taken = new Set([...this.holes, ...this.owners().keys()]);
        const pieces = [...this.puzzle.pieces].filter((name) => !this.placed[name]);
        return [this.puzzle.width, this.puzzle.height, taken, pieces];
    }

    static replay(options, commands) {
        const game = new Game(options);
        for (const command of commands) if (!game.applyCommand(command)) throw new Error('記録を再現できません');
        return game;
    }
}
