/**
 * ローカルで遊ぶときのゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send(seat, command) で受け取る（オンライン対戦のコントローラーと同じ形）
 * 遊び方は2つ
 * - team：自分の泥棒だけを動かし、ほかの泥棒は CPU が受け持つ
 * - all：1人で全員の泥棒を動かす
 * 操作のたびに { players, options, commands, mode } を保存し、「続きから」で記録から再現する
 * 待ったはない（めくった部屋やダイスの目を見たあとに戻すと、有利になるため）
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { suggest, runCpuStep, isCpuTurn } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

export const CPU_STEP_DELAY_MS = 550;
const SAVE_KEY = 'burgle-bros.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players, options, mode } か、保存した { players, options, commands, mode }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.mode = setup.mode === 'all' ? 'all' : 'team';
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = Math.max(0, this.game.players.findIndex(p => !p.isCPU));
        this.cancelCpu = null;
        this.save();
    }

    // 対戦の印（結果を二重に数えないため）
    get seed() {
        return this.game.options.seed;
    }

    getView() {
        return createGameView(this.game, this.viewSeat());
    }

    // ビューの「自分」：全員を操作するときは手番の人
    viewSeat() {
        return this.mode === 'all' ? this.game.current : this.humanSeat;
    }

    canControl(seat) {
        if (this.mode === 'all') return true;
        return seat === this.humanSeat && !this.game.players[seat]?.isCPU;
    }

    send(seat, command) {
        if (!this.canControl(seat) || this.game.isOver()) return false;
        return this.apply(() => this.game.applyCommand(seat, command));
    }

    // ヒント：手番の人を動かせるなら、おすすめ { seat, command }。状態は変えない
    suggest() {
        const seat = this.game.actors()[0];
        if (seat === undefined || !this.canControl(seat)) return null;
        const command = suggest(this.game, seat);
        return command ? { seat, command } : null;
    }

    apply(action) {
        const before = this.game.persist();
        let ok;
        try {
            ok = action();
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
        if (this.mode !== 'team' || !isCpuTurn(this.game)) return;
        if (this.stallGuard.stopped(this.game)) return;
        // 盤やカードの動きが終わってから間をおく（CPU の手が動きを追い越さない）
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
        }, CPU_STEP_DELAY_MS);
    }

    save() {
        saveSlot.save(this.game, { mode: this.mode });
    }

    stop() {
        this.cancelCpu?.();
    }
}
