/**
 * ローカル対戦（CPU 戦と、1台で2人）の進行役
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦の進行役と同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 *
 * 全員が同時に選ぶので、人の番が残っているうちに CPU の向きを先に決めておく（人の向きは CPU に見えない）
 * 人が全員脱落したあとは、間を置いて CPU だけで進める
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, suggest } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const WATCH_DELAY_MS = 260;
const SAVE_KEY = 'light-trails.save';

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
            : new Game(setup.players, setup.options ?? {});
        this.humanSeats = this.game.players.filter(p => !p.isCPU).map(p => p.id);
        this.cpuWait = null;
        this.save();
    }

    // いま向きを選ぶ人（1台で2人なら順に）
    chooser() {
        return this.game.actors().find(s => this.humanSeats.includes(s)) ?? null;
    }

    getView() {
        return createGameView(this.game, this.chooser() ?? this.humanSeats[0] ?? null);
    }

    hint() {
        const seat = this.chooser();
        return seat === null ? null : suggest(this.game, seat);
    }

    send(command) {
        const seat = this.chooser();
        if (seat === null) return false;
        const before = this.game.persist();
        let ok;
        try {
            ok = this.game.applyCommand(seat, command);
        } catch (error) {
            console.error(error);
            this.game = Game.replay(before.players, before.options, before.commands);
            ok = false;
        }
        if (!ok) {
            this.listeners.onError?.(this.game.lastError ?? 'その操作はできません');
            return false;
        }
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
        return true;
    }

    runCpus() {
        const before = this.game.commands.length;
        const turn = this.game.ply;
        for (const seat of cpuActors(this.game)) {
            if (this.game.ply !== turn || this.game.isOver()) break;
            try {
                runCpuStep(this.game, seat);
            } catch (error) {
                console.error(error);
            }
        }
        if (this.stallGuard.record(this.game, before)) this.listeners.onError?.(STALL_MESSAGE);
        this.save();
    }

    scheduleCpu() {
        this.cancelCpu();
        if (!cpuActors(this.game).length || this.stallGuard.stopped(this.game)) return;
        if (this.chooser() !== null) {
            this.runCpus();
            this.listeners.onUpdate?.();
            return;
        }
        this.cpuWait = Motion.afterIdle(() => {
            this.cpuWait = null;
            this.runCpus();
            try {
                this.listeners.onUpdate?.();
            } finally {
                this.scheduleCpu();
            }
        }, WATCH_DELAY_MS);
    }

    cancelCpu() {
        this.cpuWait?.();
        this.cpuWait = null;
    }

    save() {
        saveSlot.save(this.game);
    }

    stop() {
        this.cancelCpu();
    }
}
