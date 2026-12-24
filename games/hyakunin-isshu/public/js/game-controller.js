/**
 * ローカルのコントローラー（練習・CPU 対戦）。画面には getView() でビューを渡し、操作は send() で受け取る
 * 時計は、始まりからの経過ミリ秒。遊び方などを開いている間と、別のタブを見ている間は止める
 * 操作のたびに { mode, players, level, size, speed, focus, seed, commands, elapsed } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runUntil, suggest } from './cpu-player.js';
import { createSeed } from './random.js';
import { createSaveSlot } from './safe-storage.js';

export const TICK_MS = 50;
const SAVE_EVERY_MS = 2000;
const systemClock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

const optionsOf = (setup) => ({
    seed: setup.seed, mode: setup.mode, level: setup.level, size: setup.size, speed: setup.speed, focus: setup.focus
});

const saveSlot = createSaveSlot('hyakunin-isshu.save', {
    validate: (saved) => Array.isArray(saved?.players) && Array.isArray(saved.commands),
    replay: (saved) => {
        if (Game.replay(saved.players, optionsOf(saved), saved.commands).isOver) throw new Error('終わっている');
    },
    persist: () => ({})
});

export default class LocalGameController {
    // setup: { mode, players, level, size, speed, focus, seed?, commands?, elapsed? }
    constructor(setup, listeners = {}, { clock = systemClock, autoStart = true } = {}) {
        this.listeners = listeners;
        this.clock = clock;
        this.setup = {
            mode: setup.mode ?? 'cpu', players: setup.players, level: setup.level ?? 'normal',
            size: setup.size ?? 12, speed: setup.speed ?? 'normal', focus: setup.focus ?? [], seed: setup.seed ?? createSeed()
        };
        this.game = setup.commands
            ? Game.replay(this.setup.players, optionsOf(this.setup), setup.commands)
            : new Game(this.setup.players, optionsOf(this.setup));
        this.humanSeat = Math.max(0, this.setup.players.findIndex((p) => !p.isCPU));
        const elapsed = Math.max(setup.elapsed ?? 0, this.game.lastT);
        this.offset = this.clock() - elapsed;
        this.paused = false;
        this.pausedAt = 0;
        this.lastSave = elapsed;
        this.timer = null;
        this.persist();
        if (autoStart) this.start();
    }

    static loadSaved() { return saveSlot.load(); }
    static peekSaved() { return saveSlot.peek(); }
    static clearSaved() { saveSlot.clear(); }

    get isOnline() { return false; }

    now() { return this.paused ? this.pausedAt : this.clock() - this.offset; }

    getView() { return createGameView(this.game, this.humanSeat); }

    start() {
        if (this.timer || typeof setInterval === 'undefined') return;
        this.timer = setInterval(() => this.tick(), TICK_MS);
    }

    stop() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        if (!this.game.isOver) this.persist();
    }

    // 時刻が来たこと（字が出る・時間切れ・CPU の手）を起こす
    tick() {
        if (this.paused || this.game.isOver) return;
        if (runUntil(this.game, this.now()) > 0) {
            this.persist();
            this.listeners.onUpdate?.();
        } else if (this.now() - this.lastSave >= SAVE_EVERY_MS) this.persist();
    }

    // 人の操作（取る・見送る）。時刻は今の時計で付ける
    send(command) {
        if (this.paused || this.game.isOver || (command?.type !== 'take' && command?.type !== 'pass')) return false;
        const t = this.now();
        const moved = runUntil(this.game, t);
        const ok = this.game.applyCommand(this.humanSeat, { ...command, t: Math.max(t, this.game.lastT) });
        const error = this.game.lastError;
        if (ok) runUntil(this.game, t);
        this.persist();
        if (ok || moved) this.listeners.onUpdate?.();
        if (!ok) this.listeners.onError?.(error);
        return ok;
    }

    hint() { return suggest(this.game, this.humanSeat); }

    pause() {
        if (this.paused) return;
        this.pausedAt = this.now();
        this.paused = true;
        this.persist();
    }

    resume() {
        if (!this.paused) return;
        this.offset = this.clock() - this.pausedAt;
        this.paused = false;
    }

    persist() {
        if (this.game.isOver) {
            saveSlot.clear();
            return;
        }
        this.lastSave = this.now();
        saveSlot.save(this.game, { ...this.setup, commands: this.game.commands, elapsed: Math.round(this.lastSave) });
    }
}
