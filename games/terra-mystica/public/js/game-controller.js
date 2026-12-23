/**
 * ローカル対戦（人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（のちのオンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 */

import * as Motion from './motion/motion.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, suggest, PROFILES, normalizeLevel } from './cpu-player.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

export const CPU_DELAY_MS = [550, 900];     // CPU が手番の行動を選ぶまでの間（毎回少しずつ違う）
const CPU_QUICK_MS = 260;            // 魔力のもらい・タイル選び・準備など、見た目の変わりが小さい答えの間
const SAVE_KEY = 'terra-mystica.save';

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
        const view = createGameView(this.game, this.humanSeat);
        view.canUndo = this.undoLength() !== null;
        return view;
    }

    // ヒント：人のおすすめの手（人が答える番でなければ null）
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

    // 待ったで残す記録の長さ。自分の直前の行動と、その行動のための交換の手前まで（そのあとの CPU の手もまとめて戻す）。戻せないなら null
    undoLength() {
        const commands = this.game.commands;
        const mine = (i) => commands[i].playerId === this.humanSeat;
        for (let i = commands.length - 1; i >= 0; i--) {
            if (!mine(i)) continue;
            while (i > 0 && mine(i - 1) && commands[i - 1].command.type === 'convert') i--;
            return i;
        }
        return null;
    }

    undo() {
        const keep = this.undoLength();
        if (keep === null) return false;
        this.cancelCpu?.();
        const { players, options, commands } = this.game.persist();
        this.game = Game.replay(players, options, commands.slice(0, keep));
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
        const kind = this.game.waiting()?.kind;
        const [min, max] = CPU_DELAY_MS;
        const delay = kind === 'action' ? min + Math.random() * (max - min) : CPU_QUICK_MS;
        if (this.stallGuard.stopped(this.game)) return;
        // 盤の動きが終わってから間をおく（CPU の手が動きを追い越さない）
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

    save() {
        saveSlot.save(this.game, { level: this.level });
    }

    stop() {
        this.cancelCpu?.();
    }
}
