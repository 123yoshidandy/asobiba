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

export const CPU_ACTION_DELAY_MS = 600; // CPU が出す・獲得する・攻撃する前は、前の手が見えるように待つ
const CPU_CHOICE_DELAY_MS = 500; // 効果で選ぶものに答えるとき
const CPU_TURN_DELAY_MS = 900;   // CPU の手番の始め（あなたの手番の終わりが見えるように）
// カードが動くときは、動き終わってから数える。動きが間の代わりになるので短くする
const MOTION_ACTION_DELAY_MS = 350;
const MOTION_CHOICE_DELAY_MS = 350;
const MOTION_TURN_DELAY_MS = 600;
const SAVE_KEY = 'star-realms.save';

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
        this.humanSeat = Math.max(0, this.game.players.findIndex(p => !p.isCPU));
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
        const last = this.game.commands.at(-1);
        const moving = Motion.enabled();
        const delay = this.game.prompts.length ? (moving ? MOTION_CHOICE_DELAY_MS : CPU_CHOICE_DELAY_MS)
            : (!last || last.playerId !== this.game.current) ? (moving ? MOTION_TURN_DELAY_MS : CPU_TURN_DELAY_MS) : (moving ? MOTION_ACTION_DELAY_MS : CPU_ACTION_DELAY_MS);
        // 画面の動きが終わってから間をおいて打つ（動きを追い越さない）
        this.cancelCpu = Motion.afterIdle(() => {
            try {
                const before = this.game.commands.length;
                runCpuStep(this.game);
                this.stalls = this.game.commands.length === before ? this.stalls + 1 : 0;
                if (this.stalls >= 3) {
                    // 3回続けて進まなければ知らせる（runCpuStep がいちばん単純な手まで試すので、ふつうは起きない）
                    this.stalls = 0;
                    this.listeners.onError?.('CPU が進めませんでした');
                    return;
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
    }
}
