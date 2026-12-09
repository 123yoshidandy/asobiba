/**
 * ローカルのコントローラー（CPU 対戦）と、記録を見るリプレイのコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーも同じ形）
 *
 * 時計：始まりからの経過ミリ秒（now()）。遊び方などを開いている間と、別のタブを見ている間は止める
 * 一定の間隔で時計を見て、時刻が来たこと（CPU がカードを出す・めくり直し）を起こす（記録の時刻は、来た時刻そのもの）
 * 途中経過は保存しない（1〜3分で終わる早出しのゲームで、止まった場を読んでから再開できてしまうため）
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runUntil } from './cpu-player.js';
import { createSeed } from './random.js';

export const TICK_MS = 40;
const systemClock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

const optionsOf = setup => ({ seed: setup.seed, mode: setup.mode, level: setup.level, joker: setup.joker });

export default class LocalGameController {
    // setup: { mode, players: [{ name, isCPU }], level, joker, seed?, commands? }
    // listeners: onUpdate() / onError(message)
    constructor(setup, listeners = {}, { clock = systemClock, autoStart = true } = {}) {
        this.listeners = listeners;
        this.clock = clock;
        this.setup = {
            mode: setup.mode ?? 'cpu',
            players: setup.players,
            level: setup.level ?? 'normal',
            joker: Boolean(setup.joker),
            seed: setup.seed ?? createSeed()
        };
        const options = optionsOf(this.setup);
        this.game = setup.commands ? Game.replay(this.setup.players, options, setup.commands) : new Game(this.setup.players, options);
        this.humanSeat = this.setup.players.findIndex(player => !player.isCPU);
        this.offset = this.clock() - this.game.lastT;
        this.paused = false;
        this.pausedAt = 0;
        this.timer = null;
        if (autoStart) this.start();
    }

    get isOnline() { return false; }

    // 始まりからの経過ミリ秒
    now() {
        return this.paused ? this.pausedAt : this.clock() - this.offset;
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    start() {
        if (this.timer || typeof setInterval === 'undefined') return;
        this.timer = setInterval(() => this.tick(), TICK_MS);
    }

    stop() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }

    // 時刻が来たことを起こす
    tick() {
        if (this.paused || this.game.isOver) return;
        let moved = 0;
        try {
            moved = runUntil(this.game, this.now());
        } catch (error) {
            console.warn('時刻の処理で例外', error);
        }
        if (moved > 0) this.listeners.onUpdate?.();
    }

    // 人の操作。時刻は今の時計で付ける（先に、その時刻までに来たことを起こす）
    send(command) {
        if (this.paused || this.game.isOver || !command) return false;
        const t = this.now();
        const moved = runUntil(this.game, t);
        const ok = this.game.applyCommand(this.humanSeat, { ...command, t });
        if (!ok) {
            if (moved) this.listeners.onUpdate?.();
            this.listeners.onError?.(this.game.lastError);
            return false;
        }
        this.listeners.onUpdate?.();
        return true;
    }

    // 遊び方などを開いている間と、別のタブを見ている間は時計を止める
    pause() {
        if (this.paused) return;
        this.pausedAt = this.now();
        this.paused = true;
    }

    resume() {
        if (!this.paused) return;
        this.offset = this.clock() - this.pausedAt;
        this.paused = false;
    }

    // リプレイに渡す記録
    record() {
        return { ...this.setup, commands: structuredClone(this.game.commands) };
    }
}

// 記録を、操作の時刻どおりに見せ直す（speed 倍で進める）。画面からは同じ getView() で描く
export class ReplayController {
    constructor(record, listeners = {}, { clock = systemClock, speed = 1, autoStart = true } = {}) {
        this.listeners = listeners;
        this.clock = clock;
        this.record = record;
        this.humanSeat = Math.max(0, record.players.findIndex(player => !player.isCPU));
        this.game = new Game(record.players, optionsOf(record));
        this.index = 0;
        this.speed = speed;
        this.elapsed = 0;
        this.last = this.clock();
        this.paused = false;
        this.timer = null;
        if (autoStart) this.start();
    }

    get isOnline() { return false; }
    get isReplay() { return true; }
    get finished() { return this.index >= this.record.commands.length; }

    now() {
        return this.elapsed;
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    start() {
        if (this.timer || typeof setInterval === 'undefined') return;
        this.last = this.clock();
        this.timer = setInterval(() => this.tick(), TICK_MS);
    }

    stop() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }

    setSpeed(speed) {
        this.speed = speed;
    }

    tick() {
        const current = this.clock();
        if (!this.paused && !this.finished) this.elapsed += (current - this.last) * this.speed;
        this.last = current;
        this.advanceTo(this.elapsed);
    }

    // 時刻 t までの操作を打つ
    advanceTo(t) {
        let moved = 0;
        while (!this.finished && this.record.commands[this.index].t <= t) {
            const { seat, ...command } = this.record.commands[this.index];
            this.game.applyCommand(seat, command);
            this.index += 1;
            moved += 1;
        }
        if (this.finished) this.elapsed = Math.max(this.elapsed, this.game.lastT);
        if (moved) this.listeners.onUpdate?.();
        return moved;
    }

    send() { return false; }
    pause() { this.paused = true; }
    resume() { this.paused = false; this.last = this.clock(); }
}
