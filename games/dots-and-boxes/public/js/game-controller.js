/**
 * ローカル対戦（人間1人と CPU 1〜3人）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（のちのオンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, isCpuTurn, PROFILES, suggest, normalizeLevel } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';
import { withClockController } from './clock-kit.js';
import { createCpuThread } from './cpu-thread.js';

export const CPU_STEP_DELAY_MS = 600;   // CPU の手は、動きが見えるように間を置く（考える時間はこのあと）
export const CPU_CAPTURE_DELAY_MS = 380; // 四角を取って続けて引くときは、少し短く
const SAVE_KEY = 'dots-and-boxes.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();
    // CPU の読みは裏で行う（cpu-thread.js）
    cpuThread = createCpuThread();
    hintThread = createCpuThread();

    // setup: { players, options, level } か、保存した { players, options, commands, level }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        // CPU の強さ（easy・normal・strong）。ゲームの記録とは別に保存する
        this.level = normalizeLevel(setup.level);
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = this.game.players.findIndex(p => !p.isCPU);
        this.cpuWait = null;
        this.save();
    }

    getView() {
        const view = createGameView(this.game, this.humanSeat);
        view.canUndo = this.undoLength() !== null;
        return view;
    }

    // ヒント：人の番なら、おすすめの手（操作）を返す。状態は変えない
    suggest() {
        return suggest(this.game, this.humanSeat);
    }

    // ヒントを裏で読んで done に渡す（答えは suggest() と同じ）。読む間に局面が変わったら渡さない
    requestHint(done) {
        this.cancelHint?.();
        this.cancelHint = null;
        const game = this.game;
        const length = game.commands.length;
        const last = this.lastHint;
        if (last?.game === game && last.length === length && !game.isOver()) return done(last.command);
        const reply = (answer) => {
            if (this.game !== game || game.commands.length !== length || game.isOver()) return;
            const command = answer ?? this.suggest();
            this.lastHint = { game, length, command };
            done(command);
        };
        this.cancelHint = this.hintThread.think({ saved: game.persist(), hint: this.humanSeat }, reply);
        if (!this.cancelHint) done(this.suggest());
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

    // CPU の手を止める（待った・ホームで盤が変わったとき）
    cancelCpu() {
        this.cpuWait?.();
        this.cpuWait = null;
    }

    // CPU の番なら、間を置いて1手打たせる。例外が出ても必ず次を予約する（決めた手が通らなければ、単純な手で進める）
    scheduleCpu() {
        this.cancelCpu();
        if (this.paused || !isCpuTurn(this.game)) return;
        // 四角を取った直後（続けて引く）は間を短くする
        const last = this.game.events.at(-1);
        const delay = last?.type === 'line' && last.taken.length ? CPU_CAPTURE_DELAY_MS : CPU_STEP_DELAY_MS;
        if (this.stallGuard.stopped(this.game)) return;
        // 線を引く動きが終わってから打つ
        this.cpuWait = Motion.afterIdle(() => {
            const cancel = this.cpuThread.think({ saved: this.game.persist(), level: this.cpuLevel() }, (entry) => this.playCpu(entry));
            if (cancel) this.cpuWait = cancel;
            else this.playCpu(null);
        }, delay);
    }

    // 手番の CPU の強さ。持ち時間の残りが少ないときは「やさしい」（clock-kit.js が player.cpuLevel に入れる）
    cpuLevel() {
        return this.game.players[this.game.current]?.cpuLevel ?? this.level;
    }

    // CPU の手を打つ。entry は裏で決めた手（null なら、ここで読んで打つ）
    playCpu(entry) {
        const before = this.game.commands.length;
        try {
            if (!entry || !this.game.applyCommand(entry.playerId, entry.command)) runCpuStep(this.game, this.game.current, PROFILES[this.cpuLevel()]);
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
    }

    save() {
        saveSlot.save(this.game, { level: this.level });
    }

    stop() {
        this.cancelCpu();
        this.cpuThread.close();
        this.hintThread.close();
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
