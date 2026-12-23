/**
 * ローカル対戦（人間1人と CPU）のコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーも同じ形にする）
 * 操作のたびに { players, seed, rules, commands } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, isCpuTurn, CPU_STYLES, normalizeLevel, suggest } from './cpu-player.js';
import { createSeed } from './random.js';
import * as storage from './storage.js';
import * as Motion from './motion/motion.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

export const CPU_STEP_DELAY_MS = 700; // CPU の手は1手ずつ間を置いて見せる
const SAVE_KEY = 'save';

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players: [{ name, isCPU }], level, rules: { middleKingdom, harmony }, seed?, commands? }
    // listeners: onUpdate() / onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.setup = {
            players: setup.players,
            level: normalizeLevel(setup.level),
            rules: { middleKingdom: !!setup.rules?.middleKingdom, harmony: !!setup.rules?.harmony },
            seed: setup.seed ?? createSeed()
        };
        this.style = CPU_STYLES[this.setup.level];
        const options = { seed: this.setup.seed, ...this.setup.rules };
        this.game = setup.commands
            ? Game.replay(this.setup.players, options, setup.commands)
            : new Game(this.setup.players, options);
        this.humanSeat = this.setup.players.findIndex(player => !player.isCPU);
        this.cpuWait = null;
        this.paused = false;
        this.stalls = 0;
        this.persist();
        this.scheduleCpu(CPU_STEP_DELAY_MS + 300);
    }

    // 保存された途中経過（なければ null）
    static loadSaved() {
        const saved = storage.load(SAVE_KEY);
        if (!saved || !Array.isArray(saved.players) || !Array.isArray(saved.commands)) return null;
        try {
            Game.replay(saved.players, { seed: saved.seed, ...saved.rules }, saved.commands);
            return saved;
        } catch {
            storage.remove(SAVE_KEY);
            return null;
        }
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    // ヒント：人の番なら、おすすめの手（操作）を返す。状態は変えない
    suggest() {
        return suggest(this.game, this.humanSeat);
    }

    send(command) {
        if (this.game.currentSeat !== this.humanSeat) return false;
        if (!this.game.applyCommand(this.humanSeat, command)) {
            this.listeners.onError?.(this.game.lastError);
            return false;
        }
        this.afterMove();
        return true;
    }

    afterMove() {
        this.persist();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
    }

    // CPU の手を止める（遊び方を開いた・ホームで盤が変わったとき）
    cancelCpu() {
        this.cpuWait?.();
        this.cpuWait = null;
    }

    scheduleCpu(delay = CPU_STEP_DELAY_MS) {
        this.cancelCpu();
        if (this.paused || !isCpuTurn(this.game)) return;
        if (this.stallGuard.stopped(this.game)) return;
        // 王様やドミノの動きが終わってから打つ
        this.cpuWait = Motion.afterIdle(() => this.cpuStep(), delay);
    }

    cpuStep() {
        if (this.paused || !isCpuTurn(this.game)) return;
        const count = this.game.commands.length;
        try {
            runCpuStep(this.game, this.style);
        } catch (error) {
            console.warn('CPU の手で例外', error);
        }
        if (this.game.commands.length === count && ++this.stalls >= 3) {
            // 進まなければ、いちばん単純な答えで抜ける
            const seat = this.game.currentSeat;
            const line = this.game.pickLine;
            if (line) {
                this.game.applyCommand(seat, { type: 'pick', index: line.findIndex(s => s.king === null) });
            } else {
                const [first] = this.game.getLegalPlacements();
                this.game.applyCommand(seat, first ? { type: 'place', ...first } : { type: 'discard' });
            }
        }
        if (this.game.commands.length !== count) this.stalls = 0;
        if (this.stallGuard.record(this.game, count)) this.listeners.onError?.(STALL_MESSAGE);
        this.afterMove();
    }

    // 遊び方などを開いている間は CPU を止める
    pause() {
        this.paused = true;
        this.cancelCpu();
    }

    resume() {
        if (!this.paused) return;
        this.paused = false;
        this.scheduleCpu();
    }

    persist() {
        if (this.game.isOver) {
            storage.remove(SAVE_KEY);
        } else {
            storage.save(SAVE_KEY, { ...this.setup, commands: this.game.commands });
        }
    }

    stop() {
        this.cancelCpu();
    }
}
