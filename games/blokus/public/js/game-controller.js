/**
 * ローカル対戦（人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（のちのオンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 */

import Game, { SHARED } from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, isCpuTurn, suggest } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_DELAY_MS = 650;  // CPU が置く前に、前の手が見えるように待つ
const SAVE_KEY = 'blokus.save';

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

    // ヒント：人の番に、CPU（ふつう）が選ぶ置き方。手は打たず、記録にも入れない
    hint() {
        return suggest(this.game, this.humanSeat);
    }

    getView() {
        const view = createGameView(this.game, this.humanSeat);
        view.canUndo = this.undoLength() !== null;
        return view;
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

    // 自分の置く番がもう来ないか（自分の色も、交代で置く色も、すべて置けなくなった）
    canFastForward() {
        const { game } = this;
        return !game.isOver() && game.colors.every((c, i) => c.out || (game.owners[i] !== this.humanSeat && game.owners[i] !== SHARED));
    }

    // 残りの CPU の手を、待たずに終局まで進める
    fastForward() {
        if (!this.canFastForward()) return false;
        this.cancelCpu?.();
        this.cancelCpu = null;
        const before = this.game.commands.length;
        try {
            while (!this.game.isOver()) {
                const count = this.game.commands.length;
                runCpuStep(this.game);
                if (this.game.commands.length === count) break;
            }
        } catch (error) {
            console.error(error);
        }
        if (this.stallGuard.record(this.game, before)) this.listeners.onError?.(STALL_MESSAGE);
        this.afterChange();
        return true;
    }

    // 待ったで残す記録の長さ（自分の直前の手の前まで。そのあとの CPU の手もまとめて戻す）。戻せないなら null
    undoLength() {
        const commands = this.game.commands;
        for (let i = commands.length - 1; i >= 0; i--) {
            if (commands[i].playerId === this.humanSeat) return i;
        }
        return null;
    }

    undo() {
        const keep = this.undoLength();
        if (keep === null) return false;
        this.cancelCpu?.();
        this.cancelCpu = null;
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

    // CPU の番なら、間を置いて1手打たせる。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        this.cancelCpu = null;
        if (!isCpuTurn(this.game)) return;
        const delay = CPU_DELAY_MS;
        if (this.stallGuard.stopped(this.game)) return;
        this.cancelCpu = Motion.afterIdle(() => {
            const before = this.game.commands.length;
            try {
                runCpuStep(this.game);
                this.stalls = this.game.commands.length === before ? this.stalls + 1 : 0;
                if (this.stalls >= 3) {
                    // 3回続けて進まなければ、いちばん単純な手で抜ける（ふつうは起きない）
                    this.stalls = 0;
                    const seat = this.game.actors()[0];
                    const move = this.game.movesFor(this.game.current, { limit: 1 })[0];
                    if (move) this.game.applyCommand(seat, { type: 'place', ...move });
                }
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
