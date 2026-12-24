/**
 * ローカル対戦（1人用と、1台での2人対戦）のコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーも同じ形にする）
 * 操作のたびに { players, level, seed, lie, length?, repeat?, commands, memo } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { suggest } from './hint.js';
import { createSeed } from './random.js';
import { createSaveSlot } from './safe-storage.js';

// 「続きから」の保存（キーは storage.js の接頭辞を付けた名前）。再生できない保存は load() が <キー>.broken へよける
const saveSlot = createSaveSlot('hit-and-blow.save', {
    validate: (saved) => Array.isArray(saved?.players) && Array.isArray(saved.commands),
    replay: (saved) => Game.replay(saved.players, { level: saved.level, seed: saved.seed, lie: saved.lie, length: saved.length, repeat: saved.repeat }, saved.commands),
    persist: () => ({})
});

export default class LocalGameController {
    // setup: { players: [{ name }], level, lie?, length?, repeat?, seed?, commands?, memo? } / listeners: onUpdate() / onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.setup = { players: setup.players.map(p => ({ name: p.name })), level: setup.level, seed: setup.seed ?? createSeed(), lie: Boolean(setup.lie) };
        const options = { level: this.setup.level, seed: this.setup.seed, lie: this.setup.lie, length: setup.length, repeat: setup.repeat };
        this.game = setup.commands
            ? Game.replay(this.setup.players, options, setup.commands)
            : new Game(this.setup.players, options);
        this.setup.level = this.game.level;
        Object.assign(this.setup, this.game.custom);
        this.savedLevel = setup.level;   // 前の版の保存には無いことがある
        this.memo = Array.isArray(setup.memo) ? setup.memo : [];
        this.persist();
    }

    // 保存された途中経過（なければ null）
    static loadSaved() {
        return saveSlot.load();
    }

    // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
    static peekSaved() {
        return saveSlot.peek();
    }

    get isOnline() { return false; }

    // 「もう一度」の設定：今の対局と同じ人と難しさ（保存に難しさが無かったときは fallbackLevel）
    rematchSetup(fallbackLevel) {
        return { players: this.setup.players.map(p => ({ name: p.name })), level: this.savedLevel ? this.setup.level : fallbackLevel, ...(this.setup.lie && { lie: true }), ...this.game.custom };
    }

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
        if (this.game.isOver) saveSlot.clear();
        else saveSlot.save(this.game, { ...this.setup, commands: this.game.commands, memo: this.memo });
    }

    pause() {}
    resume() {}
    stop() {}
}
