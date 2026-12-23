/**
 * ローカル対戦（人間1人と CPU 1人か2人）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（のちのオンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 * CPU は番の初めに操作の列を決め、1つずつ間を置いて打つ（動く・建てるが目で追えるように）
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { chooseCpuTurn, runCpuStep, isCpuTurn, PROFILES, normalizeLevel, suggest as suggestStep } from './cpu-player.js';
import { stepKey } from './rules.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';
import { withClockController } from './clock-kit.js';

export const CPU_STEP_DELAY_MS = 550;
const SAVE_KEY = 'santorini.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

class LocalGameController {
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
        this.cpuWait = null;
        this.plan = null;
        this.save();
    }

    getView() {
        const view = createGameView(this.game, this.humanSeat);
        view.canUndo = this.undoLength() !== null;
        return view;
    }

    // ヒント：人のおすすめの1歩（人の番でなければ null）
    hint() {
        return suggestStep(this.game, this.humanSeat);
    }

    send(command) {
        const seat = this.humanSeat;
        if (this.game.current !== seat) return false;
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

    // CPU の1つの操作を進める。決めた列が通らなければ決め直し、それでも通らなければ番を最後まで進める
    cpuStep() {
        const game = this.game;
        const seat = game.current;
        if (!this.plan || this.plan.seat !== seat || this.plan.at !== game.commands.length || this.plan.steps.length === 0) {
            this.plan = { seat, steps: chooseCpuTurn(game, seat, PROFILES[this.level]), at: game.commands.length };
        }
        const step = this.plan.steps.shift();
        const ok = step && game.legalSteps().some(a => stepKey(a) === stepKey(step)) && game.applyCommand(seat, step);
        if (ok) {
            this.plan.at = game.commands.length;
        } else {
            this.plan = null;
            runCpuStep(game, seat, PROFILES[this.level]);
        }
    }

    // CPU の手を止める（遊び方を開いた・ホームで盤が変わったとき）
    cancelCpu() {
        this.cpuWait?.();
        this.cpuWait = null;
    }

    // CPU の番なら、間を置いて1つ打たせる。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu();
        if (this.paused || !isCpuTurn(this.game)) return;
        if (this.stallGuard.stopped(this.game)) return;
        // 職人の移動や建てる動きが終わってから打つ
        this.cpuWait = Motion.afterIdle(() => {
            const before = this.game.commands.length;
            try {
                this.cpuStep();
            } catch (error) {
                console.error(error);
                this.plan = null;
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
        saveSlot.save(this.game, { level: this.level });
    }

    stop() {
        this.cancelCpu();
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

// 持ち時間（時間切れのタイマーと、隠れている間の一時停止）は clock-kit.js
export default withClockController(LocalGameController);
