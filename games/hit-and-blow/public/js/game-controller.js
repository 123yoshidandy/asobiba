/**
 * ローカル対戦（1人用と、1台での2人対戦）のコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーも同じ形にする）
 * 操作のたびに { players, level, seed, commands, memo } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { suggest } from './hint.js';
import { createSeed } from './random.js';
import * as storage from './storage.js';

const SAVE_KEY = 'save';

export default class LocalGameController {
    // setup: { players: [{ name }], level, seed?, commands?, memo? } / listeners: onUpdate() / onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.setup = { players: setup.players.map(p => ({ name: p.name })), level: setup.level, seed: setup.seed ?? createSeed() };
        this.game = setup.commands
            ? Game.replay(this.setup.players, { level: this.setup.level, seed: this.setup.seed }, setup.commands)
            : new Game(this.setup.players, { level: this.setup.level, seed: this.setup.seed });
        this.setup.level = this.game.level;
        this.memo = Array.isArray(setup.memo) ? setup.memo : [];
        this.persist();
    }

    // 保存された途中経過（なければ null）
    static loadSaved() {
        const saved = storage.load(SAVE_KEY);
        if (!saved || !Array.isArray(saved.players) || !Array.isArray(saved.commands)) return null;
        try {
            Game.replay(saved.players, { level: saved.level, seed: saved.seed }, saved.commands);
            return saved;
        } catch {
            storage.remove(SAVE_KEY);
            return null;
        }
    }

    get isOnline() { return false; }

    // 今操作する席の見え方（1台で2人が交代で遊ぶので、見る人は操作する席）
    getView() {
        return createGameView(this.game, this.game.current ?? 0);
    }

    // ヒント：今の手番の人が打てる手。手は打たず、記録にも入れない
    hint() {
        return suggest(this.game, this.game.current);
    }

    send(command) {
        const seat = this.game.current;
        if (seat === null) return false;
        if (!this.game.applyCommand(seat, command)) {
            this.listeners.onError?.(this.game.lastError);
            return false;
        }
        this.persist();
        this.listeners.onUpdate?.();
        return true;
    }

    // 色のメモ（画面の側の書き込み。続きからでも残す）
    setMemo(memo) {
        this.memo = memo;
        this.persist();
    }

    persist() {
        if (this.game.isOver) storage.remove(SAVE_KEY);
        else storage.save(SAVE_KEY, { ...this.setup, commands: this.game.commands, memo: this.memo });
    }

    pause() {}
    resume() {}
    stop() {}
}
