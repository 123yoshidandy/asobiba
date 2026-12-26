/**
 * 詰め問題を遊ぶ側：対戦と同じ形で画面に渡すコントローラーと、解いた問題の保存
 * 乱数がないので、1手戻す・やり直すは何度でもできる。普通の対局の保存・成績には触れない
 */

import { PUZZLES } from './puzzle-data.js';
import { puzzleGame } from './puzzle-engine.js';
import { createGameView } from './game-view.js';
import { loadJson, saveJson } from './safe-storage.js';

export const PUZZLE_KEY = 'pokemon-battle.puzzle';
export const AHEAD = 3; // 解いていなくても、ここまで先は選べる

export const puzzleById = (id) => PUZZLES.find(p => p.id === id) ?? null;

// 解いた問題の番号。壊れた値は捨てる
export function loadSolved() {
    try {
        const list = loadJson(PUZZLE_KEY, []);
        return new Set(Array.isArray(list) ? list.filter(id => puzzleById(id)) : []);
    } catch {
        return new Set();
    }
}

export function recordSolved(id) {
    const solved = loadSolved();
    if (!puzzleById(id) || solved.has(id)) return;
    saveJson(PUZZLE_KEY, [...solved, id].sort((a, b) => a - b));
}

export const isOpenPuzzle = (id, solved) => !!puzzleById(id) && id <= Math.max(0, ...solved) + AHEAD;

export default class PuzzleController {
    constructor(id, listeners = {}) {
        this.def = puzzleById(id);
        this.puzzle = id;
        this.listeners = listeners;
        this.game = puzzleGame(this.def);
    }

    getView() {
        return createGameView(this.game, 0);
    }

    canControl(seat) {
        return seat === 0;
    }

    send(seat, command) {
        if (seat !== 0 || this.game.isOver()) return false;
        if (!this.game.applyCommand(0, command)) {
            this.listeners.onError?.(this.game.lastError ?? 'その操作はできません');
            return false;
        }
        this.listeners.onUpdate?.();
        return true;
    }

    get moves() {
        return this.game.commands.length;
    }

    // 直前の手を戻す（0手目ならやり直し）
    rewind(count = this.moves - 1) {
        this.game = puzzleGame(this.def, this.game.commands.slice(0, Math.max(0, count)).map(c => c.command));
    }

    // ヒント：最初に動かすポケモンだけ
    suggest() {
        const unit = this.def.first;
        return this.moves === 0 ? { seat: 0, command: { unit } } : null;
    }

    scheduleCpu() {}

    stop() {}
}
