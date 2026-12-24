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

const CPU_DELAY_MS = 900;   // CPU は人に見える速さで1手ずつ宣言する（動きが終わってから数える）
const CPU_NEXT_DELAY_MS = 3200;  // 人が脱落したあとの観戦で、CPU が次のラウンドを始めるまで結果を見せる間
const FINISH_MAX_STEPS = 10000;  // 「結果まで進める」で打つ手の上限（止まらないことへの備え）
const SAVE_KEY = 'bluff.save';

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
        this.save();
    }

    // ヒント：人の番に、CPU（ふつう）が選ぶ操作。手は打たず、記録にも入れない
    hint() {
        return suggest(this.game, this.humanSeat);
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    send(command) {
        // 結果のあと、人が残っていれば、CPU が次を始める番でも人が進める（記録は始める番の人の操作になる）
        const seat = command?.type === 'next' && this.waitsForHuman() ? this.game.starter : this.humanSeat;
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

    // 人が脱落していない間の結果の画面は、人がボタンを押すまで進めない
    waitsForHuman() {
        return this.game.phase === 'reveal' && (this.game.players[this.humanSeat]?.dice.length ?? 0) > 0;
    }

    // 人が脱落したあと：残りの CPU の手を待たずに終局まで打つ。打ったら true
    finish() {
        const game = this.game;
        if (game.isOver() || game.players[this.humanSeat]?.dice.length !== 0) return false;
        this.cancelCpu?.();
        this.cancelCpu = null;
        try {
            for (let i = 0; i < FINISH_MAX_STEPS && !game.isOver(); i++) {
                if (!runCpuStep(game)) break;
            }
        } catch (error) {
            console.error(error);
        }
        this.save();
        this.listeners.onUpdate?.();
        if (!game.isOver()) this.scheduleCpu(); // 途中で止まったら、いつもの進め方に戻す
        return true;
    }

    // CPU の番なら、間を置いて1手打たせる。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        this.cancelCpu = null;
        if (!isCpuTurn(this.game) || this.waitsForHuman()) return;
        const delay = this.game.phase === 'reveal' ? CPU_NEXT_DELAY_MS : CPU_DELAY_MS;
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
        }, delay);
    }

    save() {
        saveSlot.save(this.game);
    }

    stop() {
        this.cancelCpu?.();
        this.cancelCpu = null;
    }
}
