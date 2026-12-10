/**
 * ローカル対戦（人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（のちのオンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, isCpuTurn, suggest } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, removeItem } from './safe-storage.js';

export const CPU_PLAY_DELAY_MS = 900;   // カードを取る前は、前の出来事が見えるように長めに待つ（動きが終わってから数える）
const CPU_QUICK_DELAY_MS = 700;  // 七不思議のドラフトと、効果の選択
const SAVE_KEY = 'seven-wonders-duel.save';

export function loadSavedGame() {
    try {
        const saved = loadJson(SAVE_KEY, null);
        if (!saved?.players || !saved.options || !Array.isArray(saved.commands)) return null;
        return saved;
    } catch {
        return null;
    }
}

export function clearSavedGame() {
    removeItem(SAVE_KEY);
}

export default class LocalGameController {
    // setup: { players, options } か、保存した { players, options, commands }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = this.game.players.findIndex(p => !p.isCPU);
        this.cancelCpu = null;
        this.stalls = 0;
        this.save();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    // ヒント：人のおすすめの手（人の番でなければ null）
    hint() {
        return suggest(this.game, this.humanSeat);
    }

    send(command) {
        const seat = this.humanSeat;
        if (!this.game.actors().includes(seat)) return false;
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

    afterChange() {
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
    }

    // CPU の番なら、間を置いて1手打たせる。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        this.cancelCpu = null;
        if (!isCpuTurn(this.game)) return;
        const delay = this.game.phase === 'play' ? CPU_PLAY_DELAY_MS : CPU_QUICK_DELAY_MS;
        this.cancelCpu = Motion.afterIdle(() => {
            // 待っている間に新しい動きが始まっていたら、また動き終わるのを待つ
            if (!Motion.isIdle()) return this.scheduleCpu();
            try {
                const before = this.game.commands.length;
                runCpuStep(this.game);
                this.stalls = this.game.commands.length === before ? this.stalls + 1 : 0;
                if (this.stalls >= 3) {
                    // 3回続けて進まなければ、いちばん単純な手で抜ける（ふつうは起きない）
                    this.stalls = 0;
                    const seat = this.game.actors()[0];
                    const slot = this.game.accessibleSlots()[0];
                    [{ type: 'discard', slot }, { type: 'progress', token: this.game.tokensBoard[0] }, { type: 'progress', token: this.game.libraryDraw[0] },
                        { type: 'revive', card: this.game.discardPile[0] }, { type: 'starter', seat }].some(c => this.game.applyCommand(seat, c));
                }
            } catch (error) {
                console.error(error);
            } finally {
                this.save();
                try {
                    this.listeners.onUpdate?.();
                } finally {
                    this.scheduleCpu();
                }
            }
        }, delay);
    }

    save() {
        try {
            if (this.game.isOver()) removeItem(SAVE_KEY);
            else saveJson(SAVE_KEY, this.game.persist());
        } catch { /* 保存できない環境でも遊べるようにする */ }
    }

    stop() {
        this.cancelCpu?.();
        this.cancelCpu = null;
    }
}
