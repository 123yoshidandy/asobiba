/**
 * ローカル対戦（CPU 戦と、2人で1台を使う対戦）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 * 待った（undo）は、記録を縮めて再現し直す。CPU 戦では、自分の直前の手とそのあとの CPU の手をまとめて戻す
 * 目隠しでは待ったを使えない（戻しても、見えたものは忘れられないため）
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, isCpuTurn, suggest } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';
import { withClockController } from './clock-kit.js';

const CPU_MOVE_MS = 700;    // 前の手の石が置かれる動きが見えるように待つ
const SAVE_KEY = 'hex.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    validate: (saved) => Array.isArray(saved?.players) && saved.players.length === 2 && Array.isArray(saved.commands), replay: (saved) => Game.replay(saved.players, saved.options ?? {}, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players, options } か、保存した { players, options, commands }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options ?? {}, setup.commands)
            : new Game(setup.players, setup.options ?? {});
        // 人が1人なら CPU 戦。2人なら、手番の人の席から見る
        const humans = this.game.players.filter(p => !p.isCPU).map(p => p.id);
        this.humanSeats = humans;
        this.cpuWait = null;
        this.save();
    }

    get twoPlayers() {
        return this.humanSeats.length === 2;
    }

    viewSeat() {
        return this.twoPlayers ? this.game.current : this.humanSeats[0];
    }

    getView() {
        const view = createGameView(this.game, this.viewSeat());
        view.canUndo = this.undoLength() !== null;
        return view;
    }

    // ヒント：人のおすすめの手（人の番でなければ null）
    hint() {
        const seat = this.game.current;
        return this.humanSeats.includes(seat) ? suggest(this.game, seat) : null;
    }

    send(command) {
        const seat = this.game.current;
        if (!this.humanSeats.includes(seat) || this.game.isOver()) return false;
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

    // 待ったで残す記録の長さ。戻せないなら null
    undoLength() {
        if (this.game.blind) return null;
        const commands = this.game.commands;
        for (let i = commands.length - 1; i >= 0; i--) {
            if (this.humanSeats.includes(commands[i].playerId)) return i;
        }
        return null;
    }

    undo() {
        const keep = this.undoLength();
        if (keep === null) return false;
        this.cancelCpu();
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

    // CPU の手を止める（待った・ホームで盤が変わったとき）
    cancelCpu() {
        this.cpuWait?.();
        this.cpuWait = null;
    }

    // CPU の番なら、間を置いて1手打たせる。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu();
        if (!isCpuTurn(this.game)) return;
        if (this.stallGuard.stopped(this.game)) return;
        // 石が置かれる動きが終わってから打つ
        this.cpuWait = Motion.afterIdle(() => {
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
        }, CPU_MOVE_MS);
    }

    save() {
        saveSlot.save(this.game);
    }

    stop() {
        this.cancelCpu();
    }
}

// 持ち時間（時間切れのタイマーと、隠れている間の一時停止）は clock-kit.js
export default class ClockedLocalGameController extends withClockController(LocalGameController) {
    // 遊び方を開いている間は、CPU の手と時計を止める。2人対戦でも止める（画面が隠れただけなら、2人対戦の時計は止めない）
    pauseForHelp() {
        this.helpOpen = true;
        this.cancelCpu();
        if (!this.game.clockConfig || this.pausedAt !== null || (this.game.clockSeat?.() ?? null) === null) return;
        this.pausedAt = this.wallNow();
        clearTimeout(this.flagTimer);
        this.flagTimer = null;
    }

    resume() {
        if (!this.helpOpen) super.resume();
    }

    resumeFromHelp() {
        if (!this.helpOpen) return;
        this.helpOpen = false;
        this.resume();
        this.syncClock();
        this.scheduleCpu();
    }
}
