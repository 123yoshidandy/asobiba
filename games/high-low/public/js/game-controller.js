/**
 * ローカル対戦のゲームコントローラー（1人用・人どうしの交代・人1人と CPU）
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 *
 * 人の席が2つ以上のとき（1台で交代して遊ぶ）は、今の番の席を「あなた」として見せる（隠れた情報がないので、見せ方を替えるだけ）
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from './cpu-player.js';
import * as Motion from './motion/motion.js';

const CPU_DELAY_MS = [1250, 1650];   // CPU が予想するまでの間（めくった札を見せる間のあと、毎回少しずつ違う）
const SAVE_KEY = 'high-low.save';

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
    // setup: { players, options, level } か、保存した { players, options, commands, level }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.level = normalizeLevel(setup.level);
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.cancelCpu = null;
        this.save();
    }

    // 人の席の数
    get humans() {
        return this.game.players.filter(p => !p.isCPU).length;
    }

    // 画面で「あなた」にする席。人が1人ならその席、交代で遊ぶときは今の番の席
    viewSeat() {
        const game = this.game;
        if (this.humans > 1) return game.isOver() ? game.players.findIndex(p => !p.isCPU) : game.turn;
        return game.players.findIndex(p => !p.isCPU);
    }

    getView() {
        return createGameView(this.game, this.viewSeat());
    }

    send(command) {
        const seat = this.viewSeat();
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
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
        return true;
    }

    // CPU の番なら、間を置いて1手打たせる。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        this.cancelCpu = null;
        const game = this.game;
        if (cpuActors(game)[0] === undefined) return;
        const [min, max] = CPU_DELAY_MS;
        const delay = min + Math.random() * (max - min);
        this.cancelCpu = Motion.afterIdle(() => {
            this.cancelCpu = null;
            try {
                const next = cpuActors(this.game)[0];
                if (next !== undefined) runCpuStep(this.game, next, PROFILES[this.level]);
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
        this.cancelCpu?.();
        this.cancelCpu = null;
    }
}
