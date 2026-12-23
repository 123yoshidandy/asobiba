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

const CPU_PLAY_DELAY_MS = [500, 850];  // CPU が出すまでの間（毎回少しずつ違う）
const CPU_GIVE_DELAY_MS = [500, 900];  // CPU が交換の札を選ぶまでの間
const AFTER_FLUSH_MS = 500;            // 場が流れたら、少し待つ
const AFTER_DEAL_MS = 700;             // 配り直しや交換のあと、手札を見せる分だけ待つ
const SAVE_KEY = 'daifugo.save';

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
        this.afterChange();
        return true;
    }

    afterChange() {
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
    }

    // 手番の CPU を、間を置いて動かす。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        if (cpuActors(this.game).length === 0) return;
        const [min, max] = this.game.phase === 'exchange' ? CPU_GIVE_DELAY_MS : CPU_PLAY_DELAY_MS;
        const last = this.game.events.at(-1)?.type;
        const delay = min + Math.random() * (max - min)
            + (last === 'flush' ? AFTER_FLUSH_MS : 0) + (['deal', 'tribute', 'exchange', 'lead'].includes(last) ? AFTER_DEAL_MS : 0);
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
                this.save();
                try {
                    this.listeners.onUpdate?.();
                } finally {
                    this.scheduleCpu();
                }
            }
        }, delay);
    }

    // 自分があがった（都落ちした）あと：このラウンドが終わるまで、CPU の手を間を置かずに進める
    fastForward() {
        const { game } = this;
        if (game.phase !== 'play' || !game.players[this.humanSeat].out) return;
        this.cancelCpu?.();
        const { round } = game;
        const before = game.commands.length;
        try {
            for (let i = 0; i < 1000 && game.round === round && game.phase === 'play'; i++) {
                const seat = cpuActors(game)[0];
                if (seat === undefined || !runCpuStep(game, seat, PROFILES[this.level])) break;
            }
        } catch (error) {
            console.error(error);
        }
        if (this.stallGuard.record(game, before)) this.listeners.onError?.(STALL_MESSAGE);
        this.afterChange();
    }

    save() {
        saveSlot.save(this.game, { level: this.level });
    }

    stop() {
        this.cancelCpu?.();
    }
}
