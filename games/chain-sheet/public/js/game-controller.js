/**
 * ローカル対戦のコントローラー（1人、または 1人と CPU）
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, suggest } from './cpu-player.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

export const CPU_DELAY_MS = 900;

const saveSlot = createSaveSlot('chain-sheet.save', {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();

export default class LocalGameController {
    stallGuard = createStallGuard();

    // setup: { players, options: { seed, cpuLevel }, commands? }
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.game = Game.replay(setup.players, setup.options, setup.commands ?? []);
        this.seat = Math.max(0, this.game.players.findIndex((p) => !p.isCPU));
        this.timer = null;
        this.paused = false;
        this.save();
    }

    get isOnline() { return false; }

    getView() { return createGameView(this.game, this.seat); }

    hint() { return suggest(this.game, this.seat); }

    send(command) {
        if (!this.game.applyCommand(this.seat, command)) {
            this.listeners.onError?.(this.game.lastError);
            return false;
        }
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
        return true;
    }

    cpuTurn() {
        const seat = this.game.actor();
        return seat !== null && this.game.players[seat].isCPU;
    }

    scheduleCpu() {
        clearTimeout(this.timer);
        if (this.paused || !this.cpuTurn() || this.stallGuard.stopped(this.game)) return;
        this.timer = setTimeout(() => {
            const before = this.game.commands.length;
            try {
                runCpuStep(this.game);
            } catch (error) {
                console.error(error);
            }
            if (this.stallGuard.record(this.game, before)) this.listeners.onError?.(STALL_MESSAGE);
            this.save();
            this.listeners.onUpdate?.();
            this.scheduleCpu();
        }, CPU_DELAY_MS);
    }

    pause() {
        this.paused = true;
        clearTimeout(this.timer);
    }

    resume() {
        this.paused = false;
        this.scheduleCpu();
    }

    save() { saveSlot.save(this.game); }

    stop() { this.pause(); }
}
