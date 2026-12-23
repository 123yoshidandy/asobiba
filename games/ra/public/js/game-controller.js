/**
 * ローカル対戦（人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（のちのオンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, isCpuTurn, suggest } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

// 以下の待ちは、動きが終わってから数える
const CPU_TURN_START_MS = 1000;  // 手番を始める前は、引いたタイルや競りの結果が見えるように長めに待つ
const CPU_STEP_MS = 650;         // 手番の中の操作
const SAVE_KEY = 'ra.save';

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
        this.humanSeat = this.game.players.findIndex(p => !p.isCPU);
        this.cancelCpu = null;
        this.paused = false;
        this.save();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    // ヒント：人の番なら、おすすめの手を返す（記録は変えない）。人の番でなければ null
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

    // CPU の番なら、間を置いて1手打たせる。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        this.cancelCpu = null;
        if (this.paused || !isCpuTurn(this.game)) return;
        // 手番の操作の前は長めに、競りの答えは短めに待つ
        const fresh = this.game.phase === 'play';
        // 表の太陽駒がなくなった人は時代の終わりまで選ぶことがないので、間を半分にする
        const resting = this.game.players[this.humanSeat]?.suns.every(s => !s.up);
        const delay = (fresh ? CPU_TURN_START_MS : CPU_STEP_MS) / (resting ? 2 : 1);
        if (this.stallGuard.stopped(this.game)) return;
        this.cancelCpu = Motion.afterIdle(() => {
            // 待っている間に新しい動きが始まっていたら、また動き終わるのを待つ
            if (!Motion.isIdle()) return this.scheduleCpu();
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
        }, delay);
    }

    // 時代の得点を読んでいる間は、CPU を止める
    pause() {
        this.paused = true;
        this.stop();
    }

    resume() {
        if (!this.paused) return;
        this.paused = false;
        this.scheduleCpu();
    }

    save() {
        saveSlot.save(this.game);
    }

    stop() {
        this.cancelCpu?.();
        this.cancelCpu = null;
    }
}
