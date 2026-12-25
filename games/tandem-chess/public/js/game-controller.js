/**
 * ローカルのゲーム（人1人と CPU 3人）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, suggest } from './cpu-player.js';
import { addRecord } from './records.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_DELAY_MS = 750;
const SAVE_KEY = 'tandem-chess.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    stallGuard = createStallGuard();

    // setup: { players, options } か、保存した { players, options, commands }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options ?? {}, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = Math.max(0, this.game.players.findIndex(p => !p.isCPU));
        this.cpuWait = null;
        this.recorded = this.game.isOver();
        this.save();
    }

    hint() {
        return suggest(this.game, this.humanSeat);
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    send(command) {
        if (!this.game.applyCommand(this.humanSeat, command)) {
            this.listeners.onError?.(this.game.lastError ?? 'その操作はできません');
            return false;
        }
        this.afterChange();
        return true;
    }

    // 待った：自分の直前の手の前まで戻す（そのあとの CPU の手も戻る）
    canUndo() {
        return !this.game.isOver() && this.game.commands.some(c => c.playerId === this.humanSeat);
    }

    undo() {
        if (!this.canUndo()) return false;
        const { players, options, commands } = this.game.persist();
        let cut = commands.length - 1;
        while (commands[cut].playerId !== this.humanSeat) cut--;
        this.cancelCpu();
        this.game = Game.replay(players, options, commands.slice(0, cut));
        this.stallGuard = createStallGuard();
        this.afterChange();
        return true;
    }

    afterChange() {
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
    }

    cancelCpu() {
        this.cpuWait?.();
        this.cpuWait = null;
    }

    scheduleCpu() {
        this.cancelCpu();
        if (cpuActors(this.game).length === 0 || this.stallGuard.stopped(this.game)) return;
        this.cpuWait = Motion.afterIdle(() => {
            const before = this.game.commands.length;
            try {
                const seat = cpuActors(this.game)[0];
                if (seat !== undefined) runCpuStep(this.game, seat);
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
        }, CPU_DELAY_MS);
    }

    save() {
        saveSlot.save(this.game);
        if (this.game.isOver() && !this.recorded) {
            this.recorded = true;
            const level = this.game.players.find(p => p.isCPU)?.cpuLevel;
            if (level) addRecord({ level, won: this.game.winners.includes(this.humanSeat) });
        }
    }

    stop() {
        this.cancelCpu();
    }
}
