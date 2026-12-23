/**
 * ローカル対戦（人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import * as Motion from './motion/motion.js';
import { runCpuStep, cpuActors, suggest } from './cpu-player.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_DELAY_MS = [420, 640];  // CPU が1手打つまでの間（毎回少しずつ違う）
const CPU_SLOW_MS = 500;          // 戦闘・暴動・手番の始めは、見せる分だけ長く待つ
const SAVE_KEY = 'root.save';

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
        this.stalls = 0;
        this.save();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    // ヒント：人のおすすめの手（人の番でなければ null）
    hint() {
        return suggest(this.game, this.humanSeat);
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

    // 番の CPU を、間を置いて動かす。例外が出ても必ず次を予約する。3回続けて進まなければ、いちばん単純な答えで抜ける
    scheduleCpu() {
        this.cancelCpu?.();
        if (cpuActors(this.game).length === 0) return;
        const [min, max] = CPU_DELAY_MS;
        const last = this.game.events.at(-1);
        const slow = last && ['battle', 'revolt', 'turn', 'turmoil'].includes(last.type);
        const delay = min + Math.random() * (max - min) + (slow ? CPU_SLOW_MS : 0);
        if (this.stallGuard.stopped(this.game)) return;
        // 盤の動きが終わってから間をおく（CPU の手が動きを追い越さない）
        this.cancelCpu = Motion.afterIdle(() => {
            const before = this.game.commands.length;
            try {
                const seat = cpuActors(this.game)[0];
                if (seat !== undefined) runCpuStep(this.game, seat);
            } catch (error) {
                console.error(error);
            } finally {
                this.stalls = this.game.commands.length === before ? this.stalls + 1 : 0;
                if (this.stalls >= 3) this.forceProgress();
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

    forceProgress() {
        this.stalls = 0;
        const seat = cpuActors(this.game)[0];
        if (seat === undefined) return;
        const legal = this.game.legalActions(seat);
        const action = legal.find(a => a.type === 'next') ?? legal.find(a => a.card === null) ?? legal[0];
        if (!action) return;
        const command = action.type === 'discard'
            ? { type: 'discard', cards: this.game.players[seat].hand.slice(0, action.count) }
            : { ...action, ...(action.max ? { count: 1 } : {}) };
        try {
            this.game.applyCommand(seat, command);
        } catch (error) {
            console.error(error);
        }
    }

    save() {
        saveSlot.save(this.game);
    }

    stop() {
        this.cancelCpu?.();
    }
}
