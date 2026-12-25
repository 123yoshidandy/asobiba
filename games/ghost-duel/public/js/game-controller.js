/**
 * ローカル対戦（人1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 * 相手の駒の正体を隠すゲームなので、2人で1台は使わず、待ったもない
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, isCpuTurn, suggest } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';
import { withClockController } from './clock-kit.js';

const CPU_MOVE_MS = 750;    // 前の手の動きが見えるように待つ
const CPU_SETUP_MS = 400;   // 並べる手は、画面が整ってから
const SAVE_KEY = 'ghost-duel.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    validate: (saved) => Array.isArray(saved?.players) && saved.players.length === 2 && Array.isArray(saved.commands), replay: (saved) => Game.replay(saved.players, saved.options ?? {}, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players, options } か、保存した { players, options, commands }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options ?? {}, setup.commands)
            : new Game(setup.players, setup.options ?? {});
        this.humanSeat = Math.max(0, this.game.players.findIndex(p => !p.isCPU));
        this.cpuWait = null;
        this.save();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    // ヒント：人のおすすめの手（操作できないときは null）
    hint() {
        return suggest(this.game, this.humanSeat);
    }

    send(command) {
        const seat = this.humanSeat;
        if (!this.game.actors().includes(seat)) return false;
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
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
    }

    // CPU の手を止める（ホームで盤が変わったとき）
    cancelCpu() {
        this.cpuWait?.();
        this.cpuWait = null;
    }

    // CPU の番なら、間を置いて1手打たせる。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu();
        if (!isCpuTurn(this.game)) return;
        if (this.stallGuard.stopped(this.game)) return;
        // 駒の動きが終わってから打つ
        this.cpuWait = Motion.afterIdle(() => {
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
        }, this.game.phase === 'setup' ? CPU_SETUP_MS : CPU_MOVE_MS);
    }

    save() {
        saveSlot.save(this.game);
    }

    stop() {
        this.cancelCpu();
    }
}

// 持ち時間（時間切れのタイマーと、隠れている間の一時停止）は clock-kit.js
export default withClockController(LocalGameController);
