/**
 * ローカルのゲーム（1人で遊ぶか、人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（のちのオンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 * 終わったら、あなたの持ち点と勝ち負けを記録に足す（終わった時点で途中経過を消すので、二重には数えない）
 * あなたが脱落したら、残りの CPU の対戦は待たずに最後まで進める
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, suggest, PROFILES, normalizeLevel } from './cpu-player.js';
import { addRecord } from './records.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { createRandom } from './random.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_DELAY_MS = [750, 1000];   // CPU が振る・選ぶまでの間（毎回少しずつ違う）
const CPU_BET_MS = [300, 500];      // CPU の賭けは、短く
const CPU_SETTLE_MS = 3200;         // 人がいない対戦の精算は、読む時間を長めに待つ
const SAVE_KEY = 'chinchirorin.save';
const MAX_FAST_STEPS = 20000;

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players, options, level } か、保存した { players, options, commands, level }。listeners: onUpdate()・onError(message)・onRecord(record)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.level = normalizeLevel(setup.level);
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = this.game.players.findIndex(p => !p.isCPU);
        this.cpuWait = null;
        this.recorded = this.game.isOver();
        this.save();
    }

    // ヒント：人のおすすめの手（人の番でなければ null）
    hint() {
        return suggest(this.game, this.humanSeat);
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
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

    // 待たずに、いま待っている CPU の手を打つ（精算を読み終えて、先へ進みたいとき）
    advance() {
        if (this.game.isOver() || cpuActors(this.game).length === 0) return false;
        this.cancelCpu();
        this.stepCpu();
        return true;
    }

    // あなたが脱落していて、精算の表示でもないとき
    humanOut() {
        const me = this.game.players[this.humanSeat];
        return !!me?.out && !this.game.isOver() && this.game.phase !== 'settled';
    }

    // 残りの CPU の対戦を、待たずに最後まで進める
    fastForward() {
        let steps = 0;
        while (!this.game.isOver() && steps++ < MAX_FAST_STEPS) {
            const seat = cpuActors(this.game)[0];
            if (seat === undefined || !runCpuStep(this.game, seat, PROFILES[this.level])) break;
        }
        this.save();
        this.listeners.onUpdate?.();
    }

    // 手番の CPU を、間を置いて1手ずつ動かす。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu();
        if (cpuActors(this.game).length === 0) return;
        if (this.humanOut()) return this.fastForward();
        const phase = this.game.phase;
        // 人がいる対戦の精算は、自動で進めない（画面の「次の回へ」が advance を呼ぶ）
        if (phase === 'settled' && this.humanSeat >= 0) return;
        const [min, max] = phase === 'bet' ? CPU_BET_MS : CPU_DELAY_MS;
        const jitter = createRandom(this.game.options.seed ^ this.game.commands.length)();
        const delay = phase === 'settled' ? CPU_SETTLE_MS : min + jitter * (max - min);
        if (this.stallGuard.stopped(this.game)) return;
        // サイコロの転がりが終わってから打つ
        this.cpuWait = Motion.afterIdle(() => this.stepCpu(), delay);
    }

    stepCpu() {
        const before = this.game.commands.length;
        try {
            const seat = cpuActors(this.game)[0];
            if (seat !== undefined) runCpuStep(this.game, seat, PROFILES[this.level]);
        } catch (error) {
            console.error(error);
        } finally {
            if (this.stallGuard.record(this.game, before)) this.listeners.onError?.(STALL_MESSAGE);
            this.save();
            try {
                this.listeners.onUpdate?.();
            } finally {
                this.scheduleCpu();
            }
        }
    }

    save() {
        saveSlot.save(this.game, { level: this.level });
        if (this.game.isOver() && !this.recorded) {
            this.recorded = true;
            const me = this.game.results()[this.humanSeat];
            const record = addRecord({
                score: me.total,
                opponents: this.game.players.length - 1,
                level: this.level,
                won: this.game.players.length > 1 && this.game.winners.includes(this.humanSeat)
            });
            this.listeners.onRecord?.(record);
        }
    }

    stop() {
        this.cancelCpu();
    }
}
