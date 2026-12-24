/**
 * ローカル対戦（人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 *
 * ダウトを選ぶ時間は、画面が出したカードを見せ終わってから armWindow() で数え始める（オンラインでは、サーバーの時刻で数える）
 * 時間が来たら、返事をしていない人を「しない」にして進める（記録は timeout）
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, chooseCpuCommand, cpuActors, normalizeLevel, PROFILES } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_PLAY_DELAY_MS = [900, 1500];  // CPU が出すまでの間（毎回少しずつ違う）
const CPU_ANSWER_DELAY_MS = [450, 850]; // CPU が「ダウト！」と言うまでの間
const CPU_PASS_DELAY_MS = [150, 250];   // CPU がダウトしないと返事するまでの間（人数分を続けて待つので短くする）
const AFTER_DEAL_MS = 1400;             // 配るところを見せる分だけ待つ
const SAVE_KEY = 'doubt.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

// オンラインの CPU の手を見せる間（端末内の対局と同じ幅。previous は CPU が動く前の盤面）
export function onlineCpuDelay(next, previous) {
    const before = (previous ?? next).view;
    const seen = before.events?.at(-1)?.seq ?? 0;
    // 返事は、ダウトしたか（札が開いた）しないかで間を変える
    const doubted = next.view.events?.some(e => e.seq > seen && e.type === 'reveal');
    const [min, max] = before.phase === 'play' ? CPU_PLAY_DELAY_MS : doubted ? CPU_ANSWER_DELAY_MS : CPU_PASS_DELAY_MS;
    return min + Math.random() * (max - min) + (before.events?.at(-1)?.type === 'deal' ? AFTER_DEAL_MS : 0);
}

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players, options, level } か、保存した { players, options, commands, level }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.level = normalizeLevel(setup.level);
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = this.game.players.findIndex(p => !p.isCPU);
        this.cancelCpu = null;
        this.windowTimer = null;
        this.windowKey = null;
        this.save();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    send(command) {
        const before = this.game.persist();
        let ok;
        try {
            ok = this.game.applyCommand(this.humanSeat, command);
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
        this.clearWindow();
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
        return true;
    }

    // 人がダウトを選べる状態を、画面が見せ終わった。選ぶ時間を数え始める（同じ場面では1回だけ）
    armWindow() {
        const game = this.game;
        if (game.phase !== 'challenge' || !game.waitingHumans().includes(this.humanSeat)) return;
        const key = game.commands.length;
        if (this.windowKey === key) return;
        this.clearWindow();
        this.windowKey = key;
        this.windowTimer = setTimeout(() => {
            this.windowTimer = null;
            const seats = this.game.waitingHumans();
            if (this.game.phase !== 'challenge' || this.game.commands.length !== key || seats.length === 0) return;
            if (this.game.applyCommand(null, { type: 'timeout', seats })) {
                this.save();
                this.listeners.onUpdate?.();
                this.scheduleCpu();
            }
        }, game.options.challengeMs);
    }

    clearWindow() {
        clearTimeout(this.windowTimer);
        this.windowTimer = null;
        this.windowKey = null;
    }

    // 動かす CPU を、間を置いて動かす。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        this.cancelCpu = null;
        const game = this.game;
        const seat = cpuActors(game)[0];
        if (seat === undefined) return;
        const [min, max] = this.cpuDelay(seat);
        let delay = min + Math.random() * (max - min);
        if (game.commands.length === 0) delay += AFTER_DEAL_MS;
        if (this.stallGuard.stopped(this.game)) return;
        this.cancelCpu = Motion.afterIdle(() => {
            this.cancelCpu = null;
            const before = this.game.commands.length;
            try {
                const next = cpuActors(this.game)[0];
                if (next !== undefined) runCpuStep(this.game, next, PROFILES[this.level]);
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
        }, delay);
    }

    // CPU が動くまでの間の幅。返事は、ダウトしないなら短くする（決め方は手数と席で決まるので、先に見ても変わらない）
    cpuDelay(seat) {
        if (this.game.phase === 'play') return CPU_PLAY_DELAY_MS;
        try {
            const command = chooseCpuCommand(this.game, seat, PROFILES[this.level]);
            return command?.type === 'pass' ? CPU_PASS_DELAY_MS : CPU_ANSWER_DELAY_MS;
        } catch (error) {
            console.error(error);
            return CPU_ANSWER_DELAY_MS;
        }
    }

    save() {
        saveSlot.save(this.game, { level: this.level });
    }

    stop() {
        this.cancelCpu?.();
        this.cancelCpu = null;
        this.clearWindow();
    }
}
