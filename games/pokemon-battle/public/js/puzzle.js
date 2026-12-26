/**
 * 詰め問題を遊ぶ側：対戦と同じ形で画面に渡すコントローラーと、解いた問題の保存
 * 乱数がないので、1手戻す・やり直すは何度でもできる（相手のフェイズは、自分の手から打ち直される）。普通の対局の保存・成績には触れない
 */

import { PUZZLES } from './puzzle-data.js';
import { PUZZLES2 } from './puzzle2-data.js';
import { puzzleGame, foeStep } from './puzzle-engine.js';
import { CPU_STEP_DELAY_MS } from './game-controller.js';
import * as Motion from './motion/motion.js';
import { createGameView } from './game-view.js';
import { loadJson, saveJson } from './safe-storage.js';

export const PUZZLE_KEY = 'pokemon-battle.puzzle';
export const PUZZLE2_KEY = 'pokemon-battle.puzzle2'; // 2手詰め（番号は101から）。前の版の画面が書き直しても消えないように分ける
export const AHEAD = 3; // 解いていなくても、ここまで先は選べる
export const UNLOCK2 = 5; // 1手詰めをこの数解くと、2手詰めが開く

export const puzzleById = (id) => PUZZLES.find(p => p.id === id) ?? PUZZLES2.find(p => p.id === id) ?? null;

// 解いた問題の番号。壊れた値は捨てる
function loadList(storageKey, list) {
    try {
        const saved = loadJson(storageKey, []);
        return new Set(Array.isArray(saved) ? saved.filter(id => list.some(p => p.id === id)) : []);
    } catch {
        return new Set();
    }
}

export const loadSolved = () => loadList(PUZZLE_KEY, PUZZLES);
export const loadSolved2 = () => loadList(PUZZLE2_KEY, PUZZLES2);

export function recordSolved(id) {
    const [storageKey, solved] = PUZZLES2.some(p => p.id === id) ? [PUZZLE2_KEY, loadSolved2()] : [PUZZLE_KEY, loadSolved()];
    if (!puzzleById(id) || solved.has(id)) return;
    saveJson(storageKey, [...solved, id].sort((a, b) => a - b));
}

// 画面に出す番号（2手詰めは1から数える）
export const puzzleNo = (id) => (id >= PUZZLES2[0].id ? id - PUZZLES2[0].id + 1 : id);

export const isOpenPuzzle = (id, solved) => PUZZLES.some(p => p.id === id) && id <= Math.max(0, ...solved) + AHEAD;

// 2手詰め：solved は1手詰め、solved2 は2手詰めの解いた番号
export const isOpenPuzzle2 = (id, solved, solved2) => PUZZLES2.some(p => p.id === id)
    && solved.size >= UNLOCK2 && id <= Math.max(PUZZLES2[0].id - 1, ...solved2) + AHEAD;

export const canPlay = (id) => isOpenPuzzle(id, loadSolved()) || isOpenPuzzle2(id, loadSolved(), loadSolved2());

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
        this.scheduleCpu();
        return true;
    }

    get moves() {
        return this.game.commands.length;
    }

    // 直前の手を戻す（0手目ならやり直し）
    rewind(count = this.moves - 1) {
        this.stop();
        this.game = puzzleGame(this.def, this.game.commands.slice(0, Math.max(0, count)).map(c => c.command));
    }

    // ヒント：最初に動かすポケモンだけ
    suggest() {
        const unit = this.def.first;
        return this.moves === 0 ? { seat: 0, command: { unit } } : null;
    }

    // 2手詰めの相手の番：普通の対戦と同じ間をおいて、1体ずつ動かす
    scheduleCpu() {
        this.stop();
        if (this.game.current !== 1 || this.game.isOver()) return;
        this.cpuTimer = Motion.afterIdle(() => {
            foeStep(this.game);
            this.listeners.onUpdate?.();
            this.scheduleCpu();
        }, CPU_STEP_DELAY_MS);
    }

    stop() {
        this.cpuTimer?.();
    }
}
