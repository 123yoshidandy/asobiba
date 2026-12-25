/**
 * ローカルのゲーム（人と CPU、または1台を回して遊ぶ）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 * 人が1人の対局は、終わったら記録に足す
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors } from './cpu-player.js';
import { addRecord } from './records.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_DELAY_MS = [650, 900];
const CPU_AFTER_TURN_MS = 350;
const SAVE_KEY = 'mawari-shogi.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    stallGuard = createStallGuard();

    // setup: { players, options } か、保存した { players, options, commands }。listeners: onUpdate()・onError(message)・onRecord(record)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humans = this.game.players.filter(p => !p.isCPU).map(p => p.id);
        this.cpuWait = null;
        this.recorded = this.game.isOver();
        this.save();
    }

    // 画面を見ている人の席：人が1人ならその席。1台を回すときは、いまの番の人（CPU の番は最初の人）
    get viewSeat() {
        return this.humans.includes(this.game.turn) ? this.game.turn : (this.humans[0] ?? 0);
    }

    getView() {
        return createGameView(this.game, this.viewSeat);
    }

    send(command) {
        const seat = this.humans.includes(this.game.turn) ? this.game.turn : this.viewSeat;
        if (!this.game.applyCommand(seat, command)) {
            this.listeners.onError?.(this.game.lastError ?? 'その操作はできません');
            return false;
        }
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
        if (cpuActors(this.game).length === 0) return;
        const [min, max] = CPU_DELAY_MS;
        const last = this.game.events.at(-1);
        const delay = min + Math.random() * (max - min) + (last?.type === 'turn' && this.game.commands.length > 0 ? CPU_AFTER_TURN_MS : 0);
        if (this.stallGuard.stopped(this.game)) return;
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
        }, delay);
    }

    save() {
        saveSlot.save(this.game);
        if (this.game.isOver() && !this.recorded) {
            this.recorded = true;
            if (this.humans.length !== 1) return;
            const me = this.game.players[this.humans[0]];
            this.listeners.onRecord?.(addRecord({
                turns: me.turns,
                course: this.game.options.course,
                opponents: this.game.players.length - 1,
                won: this.game.winners.includes(me.id)
            }));
        }
    }

    stop() {
        this.cancelCpu();
    }
}
