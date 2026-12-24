/**
 * ローカル対戦のコントローラー：CPU の相棒と遊ぶ・1台を2人で渡して遊ぶ
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, suggest, PROFILES } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_DELAY_MS = 1100;   // CPU が1手打つまでの間
const SAVE_KEY = 'word-partners.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    stallGuard = createStallGuard();

    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.level = normalizeLevel(setup.level);
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.mode = this.game.players.some(p => p.isCPU) ? 'cpu' : 'pair';
        this.humanSeat = Math.max(0, this.game.players.findIndex(p => !p.isCPU));
        this.holder = null;      // 1台で遊ぶとき、いま端末を持っている席（渡している間は null）
        this.cancelCpu = null;
        this.save();
    }

    // 端末を渡してもらう必要がある席（なければ null）
    waitingFor() {
        if (this.mode !== 'pair' || this.game.isOver()) return null;
        return this.game.actor() === this.holder ? null : this.game.actor();
    }

    reveal() {
        this.holder = this.game.actor();
        this.listeners.onUpdate?.();
    }

    getView() {
        const seat = this.mode === 'cpu' || this.game.isOver() ? this.humanSeat
            : this.waitingFor() === null ? this.holder : null;
        return createGameView(this.game, seat);
    }

    // おすすめの手（人の番でなければ null）
    requestHint() {
        const seat = this.mode === 'cpu' ? this.humanSeat : this.holder;
        return this.waitingFor() === null && seat !== null ? suggest(this.game, seat) : null;
    }

    send(command) {
        const seat = this.mode === 'cpu' ? this.humanSeat : this.holder;
        const before = this.game.persist();
        let ok;
        try {
            ok = seat !== null && this.game.applyCommand(seat, command);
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

    // 動かす CPU を、間を置いて動かす。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.stop();
        if (cpuActors(this.game)[0] === undefined) return;
        if (this.stallGuard.stopped(this.game)) return;
        this.cancelCpu = Motion.afterIdle(() => {
            this.cancelCpu = null;
            const before = this.game.commands.length;
            try {
                const next = cpuActors(this.game)[0];
                if (next !== undefined) runCpuStep(this.game, next, PROFILES[this.level]);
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
        saveSlot.save(this.game, { level: this.level });
    }

    stop() {
        this.cancelCpu?.();
        this.cancelCpu = null;
    }
}
