/**
 * ローカル対戦（1人と CPU か、1台を回して遊ぶ）のゲームコントローラー（隠れた情報があるので、待ったはない）
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 人が2人以上のときは、番が別の人に移るとねらいの宝を隠し、reveal() で受け渡しを確かめてから見せる
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_PLAY_DELAY_MS = 900;      // CPU が出すまでの間
const SAVE_KEY = 'shift-maze.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players, options } か、保存した { players, options, commands }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeats = this.game.players.filter((p) => !p.isCPU).map((p) => p.id);
        this.humanSeat = this.humanSeats[0] ?? null;
        this.shown = this.humanSeats.length > 1 ? null : this.humanSeat; // ねらいを見せている人
        this.paused = false;
        this.cancelCpu = null;
        this.save();
    }

    get hotseat() {
        return this.humanSeats.length > 1;
    }

    // 端末を渡して、見せてもらうのを待っている人
    handoffSeat() {
        const actor = this.game.actors()[0];
        return this.hotseat && this.humanSeats.includes(actor) && actor !== this.shown ? actor : null;
    }

    reveal() {
        const seat = this.handoffSeat();
        if (seat === null) return;
        this.shown = seat;
        this.listeners.onUpdate?.();
    }

    getView() {
        const handoff = this.handoffSeat();
        const seat = handoff !== null || (this.hotseat && this.game.isOver()) ? null : this.shown;
        return { ...createGameView(this.game, seat), hotseat: this.hotseat, handoff };
    }

    send(command) {
        const seat = this.shown;
        const before = this.game.persist();
        let ok = false;
        try {
            ok = seat !== null && this.handoffSeat() === null && this.game.applyCommand(seat, command);
        } catch (error) {
            // 思わぬ例外で状態が半端になったら、操作の前の状態に戻す
            console.error(error);
            this.game = Game.replay(before.players, before.options, before.commands);
        }
        if (!ok) {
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

    // 結果の窓を出している間は、CPU を止める
    pause() {
        this.paused = true;
        this.cancelCpu?.();
    }

    resume() {
        if (!this.paused) return;
        this.paused = false;
        this.scheduleCpu();
    }

    // 手番の CPU を、間を置いて動かす。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        if (this.paused || cpuActors(this.game).length === 0) return;
        if (this.stallGuard.stopped(this.game)) return;
        this.cancelCpu = Motion.afterIdle(() => {
            const before = this.game.commands.length;
            try {
                runCpuStep(this.game);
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
        }, CPU_PLAY_DELAY_MS);
    }

    save() {
        saveSlot.save(this.game);
    }

    stop() {
        this.cancelCpu?.();
    }
}
