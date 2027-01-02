/**
 * ローカル対戦（人1〜4人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 人が2人以上（1台で交代して遊ぶ）のときは、並べる人を「あなた」にする。
 * 手札を見せる前に、画面が端末の受け渡しを確かめる（needsHandoff / confirmHandoff）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, suggest, PROFILES } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_DELAY_MS = 900;   // CPU が1手打つまでの間
const SAVE_KEY = 'thirteen-poker.save';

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
        this.seat = Math.max(0, this.game.players.findIndex(p => !p.isCPU));
        this.confirmed = null;   // 受け渡しを確かめた「局と席」
        this.cancelCpu = null;
        this.save();
    }

    // 人の席の数
    get humans() {
        return this.game.players.filter(p => !p.isCPU).length;
    }

    // 並べる局面では、まだ並べていない人の席。ほかの場面は、見ていた席のまま
    get humanSeat() {
        if (this.game.phase === 'set') {
            const next = this.game.actors().find(s => !this.game.players[s].isCPU);
            if (next !== undefined) this.seat = next;
        }
        return this.seat;
    }

    needsHandoff() {
        if (this.humans < 2 || this.game.phase !== 'set') return false;
        // 確かめていない（始めた直後・読み直した直後）ときは、並べ終えていても確かめる
        if (!this.game.actors().includes(this.humanSeat) && this.confirmed !== null) return false;
        return this.confirmed !== `${this.game.round}:${this.seat}`;
    }

    confirmHandoff() {
        this.confirmed = `${this.game.round}:${this.humanSeat}`;
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    // おすすめの手（人の番でなければ null）
    hint() {
        return suggest(this.game, this.humanSeat);
    }

    send(command) {
        const before = this.game.persist();
        // 1台で交代して遊ぶときの「次へ」は、端末を持っている人が、人の全員分を押す
        const seats = command?.type === 'next' ? this.game.actors().filter(s => !this.game.players[s].isCPU) : [this.humanSeat];
        let ok;
        try {
            ok = seats.length > 0 && seats.every(seat => this.game.applyCommand(seat, command));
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
        }, CPU_DELAY_MS);
    }

    save() {
        saveSlot.save(this.game, { level: this.level });
    }

    stop() {
        this.cancelCpu?.();
        this.cancelCpu = null;
    }
}
