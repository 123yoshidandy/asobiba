/**
 * ローカルのコントローラー（タイムアタックと CPU 対戦）と、記録を見るリプレイのコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーも同じ形）
 *
 * 時計：始まりからの経過ミリ秒（now()）。遊び方などを開いている間と、別のタブを見ている間は止める
 * CPU：一定の間隔で時計を見て、取る時刻が来た CPU に取らせる（記録の時刻は、来た時刻そのもの）
 * 操作のたびに { mode, players, level, seed, commands, elapsed } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuUntil } from './cpu-player.js';
import { createSeed } from './random.js';
import { createSaveSlot } from './safe-storage.js';
import * as Motion from './motion/motion.js';

export const TICK_MS = 100;
// 「続きから」の保存（キーは storage.js の接頭辞を付けた名前）。再生できない保存は load() が <キー>.broken へよける
const saveSlot = createSaveSlot('set.save', {
    validate: (saved) => Array.isArray(saved?.players) && Array.isArray(saved.commands),
    replay: (saved) => {
        const game = Game.replay(saved.players, { seed: saved.seed, mode: saved.mode, level: saved.level, variant: saved.variant }, saved.commands);
        if (game.isOver) throw new Error('終わっている');
    },
    persist: () => ({})
});
const SAVE_EVERY_MS = 2000;
const systemClock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export default class LocalGameController {
    // setup: { mode, players: [{ name, isCPU }], level, variant?, seed?, commands?, elapsed? } / listeners: onUpdate() / onError(message)
    // variant（遊び方）は、ふつうのときは入れない（前の版の保存もそのまま読める）
    constructor(setup, listeners = {}, { clock = systemClock, autoStart = true } = {}) {
        this.listeners = listeners;
        this.clock = clock;
        this.setup = {
            mode: setup.mode ?? 'solo',
            players: setup.players,
            level: setup.level ?? 'normal',
            seed: setup.seed ?? createSeed(),
            ...(setup.variant && setup.variant !== 'standard' ? { variant: setup.variant } : {})
        };
        const options = { seed: this.setup.seed, mode: this.setup.mode, level: this.setup.level, variant: this.setup.variant };
        this.game = setup.commands ? Game.replay(this.setup.players, options, setup.commands) : new Game(this.setup.players, options);
        this.humanSeat = this.setup.players.findIndex(player => !player.isCPU);
        const elapsed = Math.max(setup.elapsed ?? 0, this.game.lastT);
        this.offset = this.clock() - elapsed;
        this.paused = false;
        this.pausedAt = 0;
        this.lastSave = elapsed;
        this.timer = null;
        this.persist();
        if (autoStart) this.start();
    }

    // 保存された途中経過（なければ null）
    static loadSaved() {
        return saveSlot.load();
    }

    // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
    static peekSaved() {
        return saveSlot.peek();
    }

    static clearSaved() {
        saveSlot.clear();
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
        if (!this.game.isOver) this.persist();
    }

    // 時刻が来た CPU に取らせる。ときどき経過時間を保存する
    // set は時計で CPU を進める作りのため、setTimeout の予約がない。代わりに、カードが飛ぶ・入る動きの間は tick を止める
    tick() {
        if (this.paused || this.game.isOver) return;
        if (!Motion.isIdle()) return; // 動きが終わるまで、CPU の手を待たせる
        let moved = 0;
        try {
            moved = runCpuUntil(this.game, this.now());
        } catch (error) {
            console.warn('CPU の手で例外', error);
        }
        if (moved > 0) {
            this.persist();
            this.listeners.onUpdate?.();
        } else if (this.now() - this.lastSave >= SAVE_EVERY_MS) {
            this.persist();
        }
    }

    // 人の操作。時刻は今の時計で付ける（先に、その時刻までに来た CPU の手を打つ）
    send(command) {
        if (this.paused || this.game.isOver || !command) return false;
        const t = this.now();
        const moved = runCpuUntil(this.game, t);
        const ok = this.game.applyCommand(this.humanSeat, { ...command, t });
        this.persist();
        if (!ok) {
            if (moved) this.listeners.onUpdate?.();
            this.listeners.onError?.(this.game.lastError);
            return false;
        }
        this.listeners.onUpdate?.();
        return true;
    }

    // ヒント：場のセットの1枚を光らせる（記録に入る。CPU 対戦では1点減る）。出せなければ null
    hint() {
        if (this.paused || this.game.isOver) return null;
        const given = this.game.hintFor(this.humanSeat);
        if (given !== null) return given;
        return this.send({ type: 'hint' }) ? this.game.hintFor(this.humanSeat) : null;
    }

    // 遊び方などを開いている間と、別のタブを見ている間は時計を止める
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

    // リプレイに渡す記録
    record() {
        return { ...this.setup, commands: structuredClone(this.game.commands) };
    }
}

// 記録を、操作の時刻どおりに見せ直す（speed 倍で進める）。画面からは同じ getView() で描く
export class ReplayController {
    constructor(record, listeners = {}, { clock = systemClock, speed = 2, autoStart = true } = {}) {
        this.listeners = listeners;
        this.clock = clock;
        this.record = record;
        this.humanSeat = Math.max(0, record.players.findIndex(player => !player.isCPU));
        this.options = { seed: record.seed, mode: record.mode, level: record.level, variant: record.variant };
        this.game = new Game(record.players, this.options);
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
    hint() { return null; }
    pause() { this.paused = true; }
    resume() { this.paused = false; this.last = this.clock(); }
}
