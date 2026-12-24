/**
 * ローカル対戦（CPU と、または1台を回して）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, suggest } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';
import { TICK_MS } from './physics.js';

const CPU_DELAY_MS = 900;   // CPU が引くまでの間。直前の引きの動きを見せる時間を足す
const SAVE_KEY = 'shogi-pile.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    stallGuard = createStallGuard();

    // setup: { players, options, level } か、保存した { players, options, commands, level }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.level = normalizeLevel(setup.level);
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humans = this.game.players.filter(p => !p.isCPU).map(p => p.id);
        this.cancelCpu = null;
        this.save();
    }

    // 人が2人以上なら、番の人の席になる
    get humanSeat() {
        return this.humans.includes(this.game.turn) ? this.game.turn : this.humans[0] ?? 0;
    }

    getView() {
        return { ...createGameView(this.game, this.humanSeat), hotseat: this.humans.length > 1 };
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
        this.stop();
        if (cpuActors(this.game)[0] === undefined) return;
        if (this.stallGuard.stopped(this.game)) return;
        this.cancelCpu = Motion.afterIdle(() => {
            this.cancelCpu = null;
            const before = this.game.commands.length;
            try {
                const next = cpuActors(this.game)[0];
                if (next !== undefined) runCpuStep(this.game, next, this.level);
            } catch (error) {
                console.error(error);
            } finally {
                if (this.stallGuard.record(this.game, before)) this.listeners.onError?.(STALL_MESSAGE);
                this.save();
                try {
                    this.listeners.onUpdate?.();
                } finally {
                    this.scheduleCpu();
                }
            }
        }, CPU_DELAY_MS + (this.game.last?.path.length ?? 0) / 2 * TICK_MS);
    }

    save() {
        saveSlot.save(this.game, { level: this.level });
    }

    stop() {
        this.cancelCpu?.();
        this.cancelCpu = null;
    }
}
