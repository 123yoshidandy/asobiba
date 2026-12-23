/**
 * ローカルのゲーム（人間1人と CPU）のコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーも同じ形にする）
 * 操作のたびに { players, seed, mission, commands } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, hasCpuWork, legalCommands, suggest } from './cpu.js';
import { createSeed } from './random.js';
import { createSaveSlot } from './safe-storage.js';
import * as Motion from './motion/motion.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

export const CPU_STEP_DELAY_MS = 900; // CPU の手は、何をしたか読める間を置いて1手ずつ見せる
const TRICK_PAUSE_MS = 1400;          // トリックが終わったら、取った人が分かるまで待つ
// カードが動くときは、動き（場へ飛ぶ・取った人へ集まる）が終わってから数える。動きが間の代わりになるので短くする
const MOTION_STEP_DELAY_MS = 600;
const MOTION_TRICK_PAUSE_MS = 600;
const DISTRESS_PAUSE_MS = 3000;       // CPU が最初のリードのときは、遭難信号と通信を選ぶ間を置く
// 「続きから」の保存（キーは storage.js の接頭辞を付けた名前）。再生できない保存は load() が <キー>.broken へよける
const saveSlot = createSaveSlot('thecrew.save', {
    validate: (saved) => Array.isArray(saved?.players) && Array.isArray(saved.commands),
    replay: (saved) => Game.replay(saved.players, { seed: saved.seed, mission: saved.mission }, saved.commands),
    persist: () => ({})
});

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players: [{ name, isCPU }], mission, seed?, commands? } / listeners: onUpdate() / onError(message) / onEnd(result)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.setup = { players: setup.players, mission: setup.mission ?? 1, seed: setup.seed ?? createSeed(), style: setup.style ?? 'normal' };
        const options = { seed: this.setup.seed, mission: this.setup.mission };
        this.game = setup.commands ? Game.replay(this.setup.players, options, setup.commands) : new Game(this.setup.players, options);
        this.humanSeat = this.setup.players.findIndex(player => !player.isCPU);
        this.cancelCpu = null;
        this.paused = false;
        this.stalls = 0;
        this.ended = this.game.isOver;
        this.persist();
        this.scheduleCpu();
    }

    static loadSaved() {
        return saveSlot.load();
    }

    // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
    static peekSaved() {
        return saveSlot.peek();
    }

    static clearSaved() {
        saveSlot.clear();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    // ヒント：人のおすすめの手（人の番でなければ null）
    hint() {
        return suggest(this.game, this.humanSeat);
    }

    send(command) {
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
        if (this.game.isOver && !this.ended) {
            this.ended = true;
            this.listeners.onEnd?.(this.game.result);
        }
        // トリックが終わった直後は、少し長く待つ
        const justFinished = this.game.trick.plays.length === 0 && this.game.lastMove?.type === 'play';
        this.scheduleCpu(justFinished ? 'trick' : 'step');
    }

    // CPU の手は、画面の動きが終わってから間をおいて打つ（動きを追い越さない）。画面がなければすぐ数え始める
    scheduleCpu(kind = 'step') {
        this.cancelCpu?.();
        this.cancelCpu = null;
        if (this.paused || !hasCpuWork(this.game)) return;
        const moving = Motion.enabled();
        let delay = kind === 'trick' ? (moving ? MOTION_TRICK_PAUSE_MS : TRICK_PAUSE_MS) : (moving ? MOTION_STEP_DELAY_MS : CPU_STEP_DELAY_MS);
        const { game } = this;
        if (game.distressAvailable() && game.players[game.current]?.isCPU && !game.players[this.humanSeat]?.jarvis) delay = DISTRESS_PAUSE_MS;
        if (this.stallGuard.stopped(this.game)) return;
        this.cancelCpu = Motion.afterIdle(() => this.cpuStep(), delay);
    }

    cpuStep() {
        if (this.paused || !hasCpuWork(this.game)) return;
        const count = this.game.commands.length;
        try {
            runCpuStep(this.game, this.setup.style);
        } catch (error) {
            console.warn('CPU の手で例外', error);
        }
        if (this.game.commands.length === count && ++this.stalls >= 3) {
            // 進まなければ、できる操作の最初のもので抜ける
            const seat = this.game.current;
            const command = seat === null || !this.game.players[seat].isCPU ? null : legalCommands(this.game, seat)[0];
            if (command) this.game.applyCommand(seat, command);
        }
        if (this.game.commands.length !== count) this.stalls = 0;
        if (this.stallGuard.record(this.game, count)) this.listeners.onError?.(STALL_MESSAGE);
        this.afterMove();
    }

    pause() {
        this.paused = true;
        this.cancelCpu?.();
    }

    resume() {
        if (!this.paused) return;
        this.paused = false;
        this.scheduleCpu();
    }

    persist() {
        if (this.game.isOver) saveSlot.clear();
        else saveSlot.save(this.game, { ...this.setup, commands: this.game.commands });
    }

    stop() {
        this.cancelCpu?.();
    }
}
