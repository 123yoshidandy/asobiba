/**
 * ローカル対戦（人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（のちのオンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, isCpuTurn } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, removeItem } from './safe-storage.js';

const CPU_GIVE_DELAY_MS = 1500;   // 親になった CPU が渡す前は、前の回の結果が見えるように長めに待つ
const CPU_ANSWER_DELAY_MS = 1100; // 受けた CPU が答えるか見るまで
const CPU_PASS_DELAY_MS = 800;    // 見た CPU が回すまで
const SAVE_KEY = 'cockroach-poker.save';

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
        const phase = this.game.phase;
        const delay = phase === 'give' ? CPU_GIVE_DELAY_MS : phase === 'pass' ? CPU_PASS_DELAY_MS : CPU_ANSWER_DELAY_MS;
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
        this.cancelCpu = null;
    }
}
