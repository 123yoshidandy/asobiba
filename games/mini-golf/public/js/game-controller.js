/**
 * ローカル対戦（人間1人と CPU 0〜3人）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 * CPU の手は、間を置き、画面の球の動きが終わってから（listeners.busy() が false になってから）打つ
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, isCpuTurn, PROFILES, suggest, normalizeLevel } from './cpu-player.js';
import * as Motion from './motion/motion.js';

export const CPU_STEP_DELAY_MS = 900;   // CPU の手の前の間
const BUSY_POLL_MS = 150;                // 球の動きの再生が終わるのを待つ間隔
const SAVE_KEY = 'mini-golf.save';

export function loadSavedGame() {
    try {
        const saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null');
        if (!saved?.players || !saved.options || !Array.isArray(saved.commands)) return null;
        return saved;
    } catch {
        return null;
    }
}

export function clearSavedGame() {
    try {
        localStorage.removeItem(SAVE_KEY);
    } catch { /* 保存できない環境でも遊べるようにする */ }
}

export default class LocalGameController {
    // setup: { players, options, level } か、保存した { players, options, commands, level }。listeners: onUpdate()・onError(message)・busy()
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        // CPU の強さ（easy・normal・strong）。ゲームの記録とは別に保存する
        this.level = normalizeLevel(setup.level);
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = this.game.players.findIndex(p => !p.isCPU);
        this.cpuWait = null;
        this.save();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    // ヒント：自分が打てるなら、おすすめの打ち方を返す。状態は変えない
    suggest() {
        return suggest(this.game, this.humanSeat);
    }

    send(command) {
        const seat = this.humanSeat;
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

    // CPU の手を止める（ホームで盤が変わったとき）
    cancelCpu() {
        this.cpuWait?.();
        this.cpuWait = null;
    }

    // CPU の番なら、間を置いて1打させる。画面が球の動きを見せている間は待つ。例外が出ても必ず次を予約する
    scheduleCpu(delay = CPU_STEP_DELAY_MS) {
        this.cancelCpu();
        if (this.paused || !isCpuTurn(this.game)) return;
        this.cpuWait = Motion.afterIdle(() => {
            if (this.listeners.busy?.()) {
                this.scheduleCpu(BUSY_POLL_MS);
                return;
            }
            try {
                runCpuStep(this.game, PROFILES[this.level]);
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
            if (this.game.isOver()) localStorage.removeItem(SAVE_KEY);
            else localStorage.setItem(SAVE_KEY, JSON.stringify({ ...this.game.persist(), level: this.level }));
        } catch { /* 保存できない環境でも遊べるようにする */ }
    }

    stop() {
        this.cancelCpu();
    }

    // 遊び方を開いている間は、CPU を止める
    pause() {
        this.paused = true;
        this.stop();
    }

    resume() {
        this.paused = false;
        this.scheduleCpu();
    }
}
