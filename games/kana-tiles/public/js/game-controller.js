/**
 * ローカル対戦（自分1人と CPU）のゲームコントローラー
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, normalizeLevel, suggest } from './cpu-player.js';
import { createSaveSlot } from './safe-storage.js';

const CPU_DELAY_MS = 900;
const SAVE_KEY = 'kana-tiles.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    // setup: { players, options, level } か、保存した { players, options, commands, level }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.level = normalizeLevel(setup.level);
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = Math.max(0, this.game.players.findIndex((p) => !p.isCPU));
        this.timer = null;
        this.save();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    hint() {
        return suggest(this.game, this.humanSeat);
    }

    send(command) {
        if (!this.game.applyCommand(this.humanSeat, command)) {
            this.listeners.onError?.(this.game.lastError ?? 'その操作はできません');
            return false;
        }
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
        return true;
    }

    scheduleCpu() {
        this.clearTimer();
        if (this.game.isOver() || !this.game.players[this.game.turn].isCPU) return;
        this.timer = setTimeout(() => {
            this.timer = null;
            runCpuStep(this.game, this.level);
            this.save();
            try {
                this.listeners.onUpdate?.();
            } finally {
                this.scheduleCpu();
            }
        }, CPU_DELAY_MS);
    }

    save() {
        saveSlot.save(this.game, { level: this.level });
    }

    clearTimer() {
        clearTimeout(this.timer);
        this.timer = null;
    }

    stop() {
        this.clearTimer();
    }
}
