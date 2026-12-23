/**
 * ローカル対戦（人間 1 人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形にする）
 * 判断が CPU のものなら、一定の間を置いて CPU に打たせる。人間の判断は待つ
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, isCpuToAct, normalizeLevel } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

// 以下の間は、動きが終わってから数える
export const CPU_STEP_DELAY_MS = 650;     // 何をしたか読める間
const AFTER_ROLE_DELAY_MS = 1000;         // カードを出した直後は、長めに見せる
const STALL_LIMIT = 3;

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players: [{ name, isCPU }], options: { seed }, commands?, level, cpuDelay? } / listeners: onUpdate() / onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.level = normalizeLevel(setup.level);
        this.cpuDelay = setup.cpuDelay ?? CPU_STEP_DELAY_MS;
        this.game = setup.commands?.length
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = this.game.players.findIndex(p => !p.isCPU);
        this.cancelCpu = null;
        this.stalls = 0;
        this.scheduleCpu();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    saveData() {
        return {
            players: this.game.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: this.game.options,
            commands: this.game.commands,
            level: this.level
        };
    }

    send(command) {
        if (!this.game.applyCommand(this.humanSeat, command)) {
            this.listeners.onError?.(this.game.lastError);
            return false;
        }
        this.listeners.onUpdate?.();
        this.scheduleCpu();
        return true;
    }

    pause() {
        this.paused = true;
        this.cancelCpu?.();
        this.cancelCpu = null;
    }

    resume() {
        this.paused = false;
        this.scheduleCpu();
    }

    delay() {
        if (this.cpuDelay !== CPU_STEP_DELAY_MS) return this.cpuDelay; // 確かめるときに縮めた間は、そのまま使う
        return this.game.events.at(-1)?.type === 'play' ? AFTER_ROLE_DELAY_MS : this.cpuDelay;
    }

    scheduleCpu() {
        this.cancelCpu?.();
        this.cancelCpu = null;
        if (this.paused || !isCpuToAct(this.game)) return;
        if (this.stallGuard.stopped(this.game)) return;
        this.cancelCpu = Motion.afterIdle(() => {
            // 待っている間に新しい動きが始まっていたら、また動き終わるのを待つ
            if (!Motion.isIdle()) return this.scheduleCpu();
            const before = this.game.commands.length;
            try {
                this.stepCpu();
            } catch (error) {
                console.error(error);
            } finally {
                if (this.stallGuard.record(this.game, before)) this.listeners.onError?.(STALL_MESSAGE);
                try {
                    this.listeners.onUpdate?.();
                } finally {
                    this.scheduleCpu();
                }
            }
        }, this.delay());
    }

    stepCpu() {
        const before = this.game.commands.length;
        try {
            runCpuStep(this.game, () => this.level);
        } catch (error) {
            console.error(error);
        }
        this.stalls = this.game.commands.length === before ? this.stalls + 1 : 0;
        if (this.stalls < STALL_LIMIT) return;
        this.stalls = 0;
        const d = this.game.decision;
        if (!d) return;
        const fallback = { action: { type: 'pass' }, finalGreenery: { type: 'finalGreenery', space: null } }[d.kind];
        if (fallback) this.game.applyCommand(d.seat, fallback);
    }

    stop() {
        this.cancelCpu?.();
        this.cancelCpu = null;
    }
}
