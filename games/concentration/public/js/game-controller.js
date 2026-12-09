/**
 * ローカル対戦（人間1人と CPU、または1人）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level, elapsedMs } を保存し、「続きから」で記録から再現する
 * 1人のときのタイムは、最初の1枚をめくってから終わるまで（画面を離れている間は数えない）
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from './cpu-player.js';
import * as Motion from './motion/motion.js';

const CPU_DELAY_MS = [520, 820];  // CPU がめくるまでの間（毎回少しずつ違う）
const SAVE_KEY = 'concentration.save';

export function loadSavedGame() {
    try {
        const saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null');
        if (!saved?.players || !saved.options || !Array.isArray(saved.commands)) return null;
        return saved;
    } catch {
        return null;
    }
}

export function clearSavedGame() {
    try {
        localStorage.removeItem(SAVE_KEY);
    } catch { /* 保存できない環境でも遊べるようにする */ }
}

export default class LocalGameController {
    // setup: { players, options, level } か、保存した { players, options, commands, level, elapsedMs }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.level = normalizeLevel(setup.level);
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = this.game.players.findIndex(p => !p.isCPU);
        this.cancelCpu = null;
        // タイム：これまでに計った分と、今計っている区間の始まり
        this.elapsedBase = Number.isFinite(setup.elapsedMs) ? Math.max(0, setup.elapsedMs) : 0;
        this.runningSince = this.game.commands.length > 0 && !this.game.isOver() ? Date.now() : null;
        this.save();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    // 最初の1枚をめくってからの時間（ミリ秒）
    elapsedMs() {
        return this.elapsedBase + (this.runningSince === null ? 0 : Date.now() - this.runningSince);
    }

    send(command) {
        const seat = this.humanSeat;
        const before = this.game.persist();
        let ok;
        try {
            ok = this.game.applyCommand(seat, command);
        } catch (error) {
            // 思わぬ例外で状態が半端になったら、操作の前の状態に戻す
            console.error(error);
            this.game = Game.replay(before.players, before.options, before.commands);
            ok = false;
        }
        if (!ok) {
            this.listeners.onError?.(this.game.lastError ?? 'その操作はできません');
            return false;
        }
        this.afterChange();
        return true;
    }

    afterChange() {
        this.tick();
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
    }

    // タイムを、最初の操作で始め、終わったら止める
    tick() {
        if (this.game.isOver()) {
            this.elapsedBase = this.elapsedMs();
            this.runningSince = null;
        } else if (this.runningSince === null && this.game.commands.length > 0) {
            this.runningSince = Date.now();
        }
    }

    // 手番の CPU を、間を置いて動かす。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        if (cpuActors(this.game).length === 0) return;
        const [min, max] = CPU_DELAY_MS;
        const delay = min + Math.random() * (max - min);
        this.cancelCpu = Motion.afterIdle(() => {
            try {
                const seat = cpuActors(this.game)[0];
                if (seat !== undefined) runCpuStep(this.game, seat, PROFILES[this.level]);
            } catch (error) {
                console.error(error);
            } finally {
                this.tick();
                this.save();
                try {
                    this.listeners.onUpdate?.();
                } finally {
                    this.scheduleCpu();
                }
            }
        }, delay);
    }

    save() {
        try {
            if (this.game.isOver()) localStorage.removeItem(SAVE_KEY);
            else localStorage.setItem(SAVE_KEY, JSON.stringify({ ...this.game.persist(), level: this.level, elapsedMs: Math.round(this.elapsedMs()) }));
        } catch { /* 保存できない環境でも遊べるようにする */ }
    }

    stop() {
        this.cancelCpu?.();
        // 離れている間はタイムを数えない
        this.elapsedBase = this.elapsedMs();
        this.runningSince = null;
        if (!this.game.isOver()) this.save();
    }
}
