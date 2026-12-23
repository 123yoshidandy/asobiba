/**
 * ローカル対戦（人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（のちのオンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 */

import * as Motion from './motion/motion.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { enumerateCombos } from './cards.js';
import { runCpuStep, isCpuTurn, cpuActor, suggest, PROFILES, normalizeLevel } from './cpu-player.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

export const CPU_STEP_DELAY_MS = 800;   // CPU が札を出す・パスするときは、動きが見えるように間を置く
const CPU_BOMB_DELAY_MS = 2000;         // 自分が爆弾を出せる間は、選んで出せるように長くする
const CPU_QUICK_DELAY_MS = 150;         // 宣言を決める・札を渡すなど、同時に決める場面は早く
const SAVE_KEY = 'tichu.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players, options, level } か、保存した { players, options, commands, level }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        // CPU の強さ（easy・normal・strong）。ゲームの記録とは別に保存する
        this.level = normalizeLevel(setup.level);
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = this.game.players.findIndex(p => !p.isCPU);
        this.cancelCpu = null;
        this.save();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    // ヒント：人のおすすめの手（人が操作する番でなければ null）
    hint() {
        return suggest(this.game, this.humanSeat);
    }

    send(command) {
        // 番でなくても、宣言・同時に決める場面・爆弾は送れる（できるかどうかは Game が決める）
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
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
    }

    // CPU の番なら、間を置いて1手打たせる。例外が出ても必ず次を予約する（決めた手が通らなければ、単純な手で進める）
    scheduleCpu() {
        this.cancelCpu?.();
        if (this.paused || !isCpuTurn(this.game)) return;
        const delay = this.cpuDelay();
        if (this.stallGuard.stopped(this.game)) return;
        // 画面の動きが終わってから間をおいて打つ（画面がなければすぐ数え始める）
        this.cancelCpu = Motion.afterIdle(() => {
            const before = this.game.commands.length;
            try {
                runCpuStep(this.game, cpuActor(this.game), PROFILES[this.level]);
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

    // ローカル対戦の CPU の間（オンラインは変えない：間の長さから手札が分かってしまう）
    cpuDelay() {
        const { game } = this;
        if (game.phase !== 'play' && game.phase !== 'dragon') return CPU_QUICK_DELAY_MS;
        const hand = game.hands[this.humanSeat];
        if (!hand) return CPU_STEP_DELAY_MS;
        // 上がったあとは選ぶことがないので、半分にする（竜の場を渡す番は残る）
        if (hand.length === 0) return CPU_STEP_DELAY_MS / 2;
        const top = game.phase === 'play' ? game.top()?.combo : null;
        const canBomb = top && game.current !== this.humanSeat && enumerateCombos(hand, top).some(c => c.type === 'bomb');
        return canBomb ? CPU_BOMB_DELAY_MS : CPU_STEP_DELAY_MS;
    }

    save() {
        saveSlot.save(this.game, { level: this.level });
    }

    stop() {
        this.cancelCpu?.();
    }

    // 遊び方を開いている間は、CPU を止める
    pause() {
        this.paused = true;
        this.stop();
    }

    resume() {
        this.paused = false;
        this.scheduleCpu();
    }
}
