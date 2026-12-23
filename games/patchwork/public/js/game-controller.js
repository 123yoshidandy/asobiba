/**
 * ローカル対戦（人間1人と CPU）のコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーも同じ形にする）
 * 操作のたびに { players, seed, level, commands } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, isCpuTurn, CPU_STYLES, suggest, normalizeLevel } from './cpu-player.js';
import { createSeed } from './random.js';
import { createSaveSlot } from './safe-storage.js';
import * as Motion from './motion/motion.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

export const CPU_STEP_DELAY_MS = 900; // CPU の手は1手ずつ間を置いて見せる
// 「続きから」の保存（キーは storage.js の接頭辞を付けた名前）。再生できない保存は load() が <キー>.broken へよける
const saveSlot = createSaveSlot('patchwork.save', {
    validate: (saved) => Array.isArray(saved?.players) && Array.isArray(saved.commands),
    replay: (saved) => Game.replay(saved.players, { seed: saved.seed }, saved.commands),
    persist: () => ({})
});

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players: [{ name, isCPU }], level, seed?, commands? }
    // listeners: onUpdate() / onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.setup = {
            players: setup.players,
            level: normalizeLevel(setup.level),
            seed: setup.seed ?? createSeed()
        };
        this.style = CPU_STYLES[this.setup.level] ?? CPU_STYLES.normal;
        const options = { seed: this.setup.seed };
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
        return saveSlot.load();
    }

    // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
    static peekSaved() {
        return saveSlot.peek();
    }

    getView() {
        const view = createGameView(this.game, this.humanSeat);
        view.canUndo = this.undoLength() !== null;
        return view;
    }

    // ヒント：人の番なら、おすすめの手（操作）を返す。状態は変えない
    suggest() {
        return suggest(this.game, this.humanSeat);
    }

    send(command) {
        if (this.game.current !== this.humanSeat) return false;
        if (!this.game.applyCommand(this.humanSeat, command)) {
            this.listeners.onError?.(this.game.lastError);
            return false;
        }
        this.afterMove();
        return true;
    }

    // 待ったで残す記録の長さ（自分の直前の手の前まで。そのあとの CPU の手もまとめて戻す）。戻せないなら null
    undoLength() {
        const commands = this.game.commands;
        for (let i = commands.length - 1; i >= 0; i--) {
            if (commands[i].seat === this.humanSeat) return i;
        }
        return null;
    }

    undo() {
        const keep = this.undoLength();
        if (keep === null) return false;
        this.cancelCpu();
        const { players, seed } = this.setup;
        this.game = Game.replay(players, { seed }, this.game.commands.slice(0, keep));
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
        // パッチを置いた動きが終わってから打つ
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
            const seat = this.game.current;
            if (this.game.pendingLeather) {
                const quilt = this.game.players[seat].quilt;
                const y = quilt.findIndex(row => row.includes(null));
                this.game.applyCommand(seat, { type: 'leather', x: quilt[y].indexOf(null), y });
            } else {
                this.game.applyCommand(seat, { type: 'advance' });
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
            saveSlot.clear();
        } else {
            saveSlot.save(this.game, { ...this.setup, commands: this.game.commands });
        }
    }

    stop() {
        this.cancelCpu();
    }
}
