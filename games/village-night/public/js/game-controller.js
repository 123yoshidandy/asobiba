/**
 * ローカル対戦（人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, suggest, PROFILES } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_DELAY_MS = 300;   // CPU が夜や投票で選ぶまでの間
const CPU_TALK_MS = 900;    // CPU が話すまでの間（読める速さ）
const SAVE_KEY = 'village-night.save';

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
        this.humans = this.game.players.filter(p => !p.isCPU).map(p => p.id);
        this.cancelCpu = null;
        this.save();
    }

    // 1人で遊ぶときは、いつもその人の席。1台を回すときは、番の来ている人の席で、だれの番でもなければ null（役を出さない）
    get humanSeat() {
        if (this.humans.length < 2) return this.humans[0] ?? null;
        return this.game.actors().find(seat => this.humans.includes(seat)) ?? null;
    }

    getView() {
        return { ...createGameView(this.game, this.humanSeat), hotseat: this.humans.length > 1 };
    }

    // おすすめの手（人の番でなければ null）
    hint() {
        return suggest(this.game, this.humanSeat);
    }

    send(command) {
        const before = this.game.persist();
        let ok;
        try {
            ok = this.game.applyCommand(this.humanSeat, command);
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
        }, this.game.phase === 'talk' ? CPU_TALK_MS : CPU_DELAY_MS);
    }

    save() {
        saveSlot.save(this.game, { level: this.level });
    }

    stop() {
        this.cancelCpu?.();
        this.cancelCpu = null;
    }
}
