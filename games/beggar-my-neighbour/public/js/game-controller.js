/**
 * ローカル対戦（人間1人と、自動でめくる相手）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 *
 * 選ぶ手がないので、相手の番のめくりも、画面が send() で進める（自動の進め方なら一定の間をおいて、手動ならボタンで）
 * ローカルでは send() は、今の番の席の札を出す（人の席の番でも、相手の席の番でも）
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { createSaveSlot } from './safe-storage.js';

const SAVE_KEY = 'beggar-my-neighbour.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    // setup: { players, options } か、保存した { players, options, commands }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = this.game.players.findIndex(p => !p.isCPU);
        this.save();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    // めくる（今の番の席の札を出す）
    send(command) {
        const before = this.game.persist();
        let ok;
        try {
            ok = this.game.applyCommand(this.game.turn, command);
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
        this.save();
        this.listeners.onUpdate?.();
        return true;
    }

    save() {
        saveSlot.save(this.game);
    }

    stop() {}
}
