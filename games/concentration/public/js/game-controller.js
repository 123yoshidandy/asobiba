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
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_DELAY_MS = [520, 820];  // CPU がめくるまでの間（毎回少しずつ違う）
const SAVE_KEY = 'concentration.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

const cpuDelayMs = () => CPU_DELAY_MS[0] + Math.random() * (CPU_DELAY_MS[1] - CPU_DELAY_MS[0]);

// オンラインの CPU の手を見せる間（端末内の対局と同じ）
export const onlineCpuDelay = () => cpuDelayMs();

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players, options, level } か、保存した { players, options, commands, level, elapsedMs }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.level = normalizeLevel(setup.level);
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = this.game.players.findIndex(p => !p.isCPU);
        this.cancelCpu = null;
        this.paused = false;
        this.hinted = setup.hinted === true; // ヒントを使った回は、ベストを更新しない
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
        } else if (!this.paused && this.runningSince === null && this.game.commands.length > 0) {
            this.runningSince = Date.now();
        }
    }

    // 手番の CPU を、間を置いて動かす。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        if (this.paused || cpuActors(this.game).length === 0) return;
        const delay = cpuDelayMs();
        if (this.stallGuard.stopped(this.game)) return;
        this.cancelCpu = Motion.afterIdle(() => {
            const before = this.game.commands.length;
            try {
                const seat = cpuActors(this.game)[0];
                if (seat !== undefined) runCpuStep(this.game, seat, PROFILES[this.level]);
            } catch (error) {
                console.error(error);
            } finally {
                if (this.stallGuard.record(this.game, before)) this.listeners.onError?.(STALL_MESSAGE);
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

    // 窓を開いている間や、画面が隠れている間は、CPU とタイムを止める
    pause() {
        if (this.paused) return;
        this.paused = true;
        this.stop();
    }

    resume() {
        if (!this.paused) return;
        this.paused = false;
        this.tick();
        this.scheduleCpu();
    }

    useHint() {
        this.hinted = true;
        this.save();
    }

    save() {
        saveSlot.save(this.game, { level: this.level, elapsedMs: Math.round(this.elapsedMs()), ...(this.hinted && { hinted: true }) });
    }

    stop() {
        this.cancelCpu?.();
        // 離れている間はタイムを数えない
        this.elapsedBase = this.elapsedMs();
        this.runningSince = null;
        if (!this.game.isOver()) this.save();
    }
}
