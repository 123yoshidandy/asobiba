/**
 * ローカル対戦（CPU 戦と、2人で1台を使う対戦）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 * 待った（undo）は、記録を縮めて再現し直す。CPU 戦では、自分の直前の手とそのあとの CPU の手をまとめて戻す
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, isCpuTurn, suggest } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { withClockController } from './clock-kit.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';
import { createCpuThread } from './cpu-thread.js';

const CPU_MOVE_MS = 700;    // 前の手のコマが落ちる動きが見えるように待つ
const SAVE_KEY = 'connect-four.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    validate: (saved) => Array.isArray(saved?.players) && saved.players.length === (saved.options?.coop || saved.options?.three ? 3 : 2) && Array.isArray(saved.commands), replay: (saved) => Game.replay(saved.players, saved.options ?? {}, saved.commands)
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

    // 同じ端末で交代に打つ（協力は、人が2人でも CPU との対局）
    get twoPlayers() {
        return !this.game.coop && this.humanSeats.length >= 2;
    }

    // 協力では、手番の人の目で見る（相手の番は先頭の人）
    viewSeat() {
        if (this.twoPlayers) return this.game.current;
        const turn = this.game.turnSeat();
        return this.humanSeats.includes(turn) ? turn : this.humanSeats[0];
    }

    getView() {
        const view = createGameView(this.game, this.viewSeat());
        view.canUndo = this.undoLength() !== null;
        return view;
    }

    // ヒント：人のおすすめの手（人の番でなければ null）
    hint() {
        const seat = this.game.turnSeat();
        return this.humanSeats.includes(seat) ? suggest(this.game, seat) : null;
    }

    // ヒントを裏で読んで done に渡す（答えは hint() と同じ）。読む間に局面が変わったら渡さない
    requestHint(done) {
        this.cancelHint?.();
        this.cancelHint = null;
        const game = this.game;
        const length = game.commands.length;
        const last = this.lastHint;
        if (last?.game === game && last.length === length && !game.isOver()) return done(last.command);
        const reply = (answer) => {
            if (this.game !== game || game.commands.length !== length || game.isOver()) return;
            const command = answer ?? this.hint();
            this.lastHint = { game, length, command };
            done(command);
        };
        const seat = this.game.turnSeat();
        if (this.humanSeats.includes(seat)) this.cancelHint = this.hintThread.think({ saved: game.persist(), hint: seat }, reply);
        if (!this.cancelHint) done(this.hint());
    }

    send(command) {
        const seat = this.game.turnSeat();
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
        // コマが落ちる動きが終わってから打つ
        this.cpuWait = Motion.afterIdle(() => {
            const cancel = this.cpuThread.think({ saved: this.game.persist() }, (entry) => this.playCpu(entry));
            if (cancel) this.cpuWait = cancel;
            else this.playCpu(null);
        }, CPU_MOVE_MS);
    }

    // CPU の手を打つ。entry は裏で決めた手（null なら、ここで読んで打つ）
    playCpu(entry) {
        const before = this.game.commands.length;
        try {
            if (!entry || !this.game.applyCommand(entry.playerId, entry.command)) runCpuStep(this.game);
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
        saveSlot.save(this.game);
    }

    stop() {
        this.cancelCpu();
        this.cpuThread.close();
        this.hintThread.close();
    }
}

// 持ち時間（時間切れのタイマーと、隠れている間の一時停止）は clock-kit.js
export default withClockController(LocalGameController);
