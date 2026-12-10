/**
 * ローカルのゲーム（人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 *
 * 時計：始まりからの経過ミリ秒（now()）。遊び方などを開いている間と、別のタブを見ている間は止める
 * 一定の間隔で時計を見て、時刻が来たこと（玉が出る・CPU の印と宣言・宣言の受け付けの終わり）を起こす（記録の時刻は、来た時刻そのもの）
 * 操作のたびに { players, options, commands, level, elapsed } を保存し、「続きから」で記録から再現する
 * 終わったら、あなたの結果を記録に足す（終わった時点で途中経過を消すので、二重には数えない）
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runUntil, nextEvent, suggest, normalizeLevel } from './cpu-player.js';
import { addRecord } from './records.js';
import { loadJson, saveJson, removeItem } from './safe-storage.js';

export const TICK_MS = 50;
const SAVE_KEY = 'bingo.save';
const SAVE_EVERY_MS = 2000;
const systemClock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function loadSavedGame() {
    const saved = loadJson(SAVE_KEY, null);
    if (!saved?.players || !saved.options || !Array.isArray(saved.commands)) return null;
    return saved;
}

export function clearSavedGame() {
    removeItem(SAVE_KEY);
}

export default class LocalGameController {
    // setup: { players, options, level } か、保存した { players, options, commands, level, elapsed }
    // listeners: onUpdate()・onError(message)・onRecord(record)
    constructor(setup, listeners = {}, { clock = systemClock, autoStart = true } = {}) {
        this.listeners = listeners;
        this.clock = clock;
        this.level = normalizeLevel(setup.level);
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.game.level = this.level;
        this.humanSeat = this.game.players.findIndex(p => !p.isCPU);
        const elapsed = Math.max(setup.elapsed ?? 0, this.game.lastT);
        this.offset = this.clock() - elapsed;
        this.paused = false;
        this.pausedAt = 0;
        this.lastSave = elapsed;
        this.timer = null;
        this.recorded = this.game.isOver();
        this.save();
        if (autoStart) this.start();
    }

    get isOnline() { return false; }

    // 始まりからの経過ミリ秒
    now() {
        return this.paused ? this.pausedAt : this.clock() - this.offset;
    }

    getView() {
        return createGameView(this.game, this.humanSeat, { nextAt: nextEvent(this.game)?.due ?? null });
    }

    // ヒント：人のおすすめの手（印をつけるマスか、宣言。なければ null）。早送りは出さない
    hint() {
        const command = suggest(this.game, this.humanSeat);
        return command && (command.type === 'mark' || command.type === 'claim') ? command : null;
    }

    start() {
        if (this.timer || typeof setInterval === 'undefined') return;
        this.timer = setInterval(() => this.tick(), TICK_MS);
    }

    stop() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        if (!this.game.isOver()) this.save();
    }

    // 時刻が来たことを起こす。ときどき経過時間を保存する
    tick() {
        if (this.paused || this.game.isOver()) return;
        let moved = 0;
        try {
            moved = runUntil(this.game, this.now());
        } catch (error) {
            console.error(error);
        }
        if (moved > 0) {
            this.save();
            this.listeners.onUpdate?.();
        } else if (this.now() - this.lastSave >= SAVE_EVERY_MS) {
            this.save();
        }
    }

    // 人の操作（印・宣言）。時刻は今の時計で付ける（先に、その時刻までに来たことを起こす）
    send(command) {
        if (this.paused || this.game.isOver() || (command?.type !== 'mark' && command?.type !== 'claim')) return false;
        const t = this.now();
        const before = this.game.persist();
        let moved = 0;
        let ok = false;
        try {
            moved = runUntil(this.game, t);
            ok = this.game.applyCommand(this.humanSeat, { ...command, t });
        } catch (error) {
            // 思わぬ例外で状態が半端になったら、操作の前の状態に戻す
            console.error(error);
            this.game = Game.replay(before.players, before.options, before.commands);
            this.game.level = this.level;
        }
        this.save();
        if (!ok) {
            if (moved) this.listeners.onUpdate?.();
            this.listeners.onError?.(this.game.lastError ?? 'その操作はできません');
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
        this.save();
    }

    resume() {
        if (!this.paused) return;
        this.offset = this.clock() - this.pausedAt;
        this.paused = false;
    }

    save() {
        try {
            if (this.game.isOver()) removeItem(SAVE_KEY);
            else {
                this.lastSave = this.now();
                saveJson(SAVE_KEY, { ...this.game.persist(), level: this.level, elapsed: Math.round(this.lastSave) });
            }
        } catch { /* 保存できない環境でも遊べるようにする */ }
        if (this.game.isOver() && !this.recorded) {
            this.recorded = true;
            const record = addRecord({
                balls: this.game.called.length,
                mode: this.game.options.mode,
                cards: this.game.options.cards,
                opponents: this.game.players.length - 1,
                level: this.level,
                auto: this.game.options.auto,
                won: this.game.winners.includes(this.humanSeat)
            });
            this.listeners.onRecord?.(record);
        }
    }
}
