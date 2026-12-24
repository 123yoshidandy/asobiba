/**
 * 1台を回して遊ぶコントローラー（オンライン対戦のコントローラーと同じ getView()・send() の形）
 * 端末を持っている人（holder）の分だけをビューに入れる。渡している間は、だれのお題も入れない
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { createSaveSlot } from './safe-storage.js';

const SAVE_KEY = 'odd-word-out.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.holder = null;
        this.voting = false;    // 話し合いを終えて、投票を始めたか
        this.save();
    }

    // 端末を渡してもらう必要がある席（なければ null）
    waitingFor() {
        const { game } = this;
        if (game.isOver() || (game.phase === 'vote' && !this.voting)) return null;
        const next = game.actors()[0];
        return next === this.holder ? null : next;
    }

    reveal() {
        this.holder = this.game.actors()[0] ?? null;
        this.listeners.onUpdate?.();
    }

    startVote() {
        this.voting = true;
        this.holder = null;
        this.listeners.onUpdate?.();
    }

    getView() {
        const seat = this.holder !== null && this.waitingFor() === null && this.game.actors().includes(this.holder) ? this.holder : null;
        return createGameView(this.game, seat);
    }

    send(command) {
        const round = this.game.round;
        if (this.holder === null || !this.game.applyCommand(this.holder, command)) {
            this.listeners.onError?.(this.game.lastError ?? 'その操作はできません');
            return false;
        }
        this.holder = null;
        // 決選になったら、もう一度話し合う
        if (this.game.round !== round) this.voting = false;
        this.save();
        this.listeners.onUpdate?.();
        return true;
    }

    save() {
        saveSlot.save(this.game);
    }

    stop() {}
}
