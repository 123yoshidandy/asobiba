/**
 * ローカル対戦（自分1人と CPU）のゲームコントローラー
 * CPU は、場が替わってから時間を測って答える。一時停止の間は、時間を進めない
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { cpuNext, runCpuStep, normalizeLevel, suggest, PROFILES } from './cpu-player.js';
import { createSaveSlot } from './safe-storage.js';

const SAVE_KEY = 'shiritori-cards.save';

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
        this.since = Date.now();    // 場の字が替わった時刻
        this.pausedAt = null;
        this.timer = null;
        this.save();
    }

    getView() {
        return { ...createGameView(this.game, this.humanSeat), paused: this.pausedAt !== null };
    }

    hint() {
        return suggest(this.game, this.humanSeat);
    }

    apply(seat, command) {
        const field = this.game.fieldId;
        if (!this.game.applyCommand(seat, command)) return false;
        if (this.game.fieldId !== field) this.since = Date.now();
        this.save();
        return true;
    }

    send(command) {
        if (this.pausedAt !== null) return false;
        if (!this.apply(this.humanSeat, command)) {
            this.listeners.onError?.(this.game.lastError ?? 'その操作はできません');
            return false;
        }
        this.listeners.onUpdate?.();
        this.scheduleCpu();
        return true;
    }

    scheduleCpu() {
        this.clearTimer();
        if (this.pausedAt !== null) return;
        const profile = PROFILES[this.level];
        const next = cpuNext(this.game, profile);
        if (!next) return;
        // 自分が「むり」を出したあとは、CPU を待たせない
        const delay = this.game.passed[this.humanSeat] ? 700 : Math.max(0, next.wait - (Date.now() - this.since));
        this.timer = setTimeout(() => {
            this.timer = null;
            const field = this.game.fieldId;
            if (runCpuStep(this.game, next.seat, profile)) {
                if (this.game.fieldId !== field) this.since = Date.now();
                this.save();
            }
            try {
                this.listeners.onUpdate?.();
            } finally {
                this.scheduleCpu();
            }
        }, delay);
    }

    pause() {
        if (this.pausedAt !== null || this.game.isOver()) return;
        this.pausedAt = Date.now();
        this.clearTimer();
    }

    resume() {
        if (this.pausedAt === null) return;
        this.since += Date.now() - this.pausedAt;
        this.pausedAt = null;
        this.scheduleCpu();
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
