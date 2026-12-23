/**
 * ローカル対戦（人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_DRAW_DELAY_MS = [650, 1050];  // CPU が引くまでの間（毎回少しずつ違う）
const FROM_HUMAN_MS = 900;              // 人の手札から引くときは、並べ替える時間を足す
const CPU_ARRANGE_DELAY_MS = 120;       // 並べ方だけを決めるとき
const AFTER_DEAL_MS = 1500;             // 配って、そろった札を捨てるのを見せる分だけ待つ
const WATCHING_RATE = 0.5;              // 人があがったあとは、残りを早く進める
const SAVE_KEY = 'old-maid.save';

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
        this.save();
        this.listeners.onUpdate?.();
        // 並べ替えでは、予約済みの CPU の手番をやり直さない（並べ替えるたびに CPU が待ち直してしまう）
        if (command.type !== 'arrange' || !this.cancelCpu) this.scheduleCpu();
        return true;
    }

    // 動かす CPU を、間を置いて動かす。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        this.cancelCpu = null;
        const game = this.game;
        const seat = cpuActors(game)[0];
        if (seat === undefined) return;
        let delay = CPU_ARRANGE_DELAY_MS;
        if (seat === game.turn) {
            const [min, max] = CPU_DRAW_DELAY_MS;
            delay = min + Math.random() * (max - min) + (game.target() === this.humanSeat ? FROM_HUMAN_MS : 0);
            if (game.players[this.humanSeat].hand.length === 0) delay *= WATCHING_RATE;
        }
        if (game.commands.every(c => c.command.type !== 'draw')) delay += AFTER_DEAL_MS;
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
        }, delay);
    }

    // 自分があがったあと：残りの CPU の手を間を置かずに進めて、終わりまで行く
    fastForward() {
        const { game } = this;
        if (game.isOver() || game.players[this.humanSeat].hand.length > 0) return;
        this.cancelCpu?.();
        this.cancelCpu = null;
        const before = game.commands.length;
        try {
            for (let i = 0; i < 2000 && !game.isOver(); i++) {
                const seat = cpuActors(game)[0];
                if (seat === undefined || !runCpuStep(game, seat, PROFILES[this.level])) break;
            }
        } catch (error) {
            console.error(error);
        }
        if (this.stallGuard.record(game, before)) this.listeners.onError?.(STALL_MESSAGE);
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
    }

    save() {
        saveSlot.save(this.game, { level: this.level });
    }

    stop() {
        this.cancelCpu?.();
        this.cancelCpu = null;
    }
}
