/**
 * ローカル対戦（人間1人と CPU、または1台で交代して遊ぶ人2人）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 * CPU は、1回に1つの操作（クリブに出す・札を出す・次へ）を、間を置いて打つ
 *
 * 人の席が2つのとき（1台で交代して遊ぶ）は、手札が見える席（今操作する人）を「あなた」として見せる。
 * 手札を見せる前に、画面が端末の受け渡しを確かめる（needsHandoff / confirmHandoff）
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_CRIB_DELAY_MS = [1100, 1600];  // CPU がクリブに出すまでの間（毎回少しずつ違う）
const CPU_PLAY_DELAY_MS = [750, 1100];   // 札を出す間
const CPU_NEXT_DELAY_MS = [300, 500];    // 数え合わせは人が「次へ」を押す。CPU だけのときの間
const AFTER_DEAL_MS = 900;               // 配り直しのあと、手札を見せる分だけ待つ
const SAVE_KEY = 'cribbage.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

// CPU が動くまでの間の幅（phase は CPU が動く前の段階）
const delayRange = (phase) => (phase === 'crib' ? CPU_CRIB_DELAY_MS : phase === 'show' ? CPU_NEXT_DELAY_MS : CPU_PLAY_DELAY_MS);
const delayIn = ([min, max], lastEvent) => min + Math.random() * (max - min) + (lastEvent === 'deal' ? AFTER_DEAL_MS : 0);

// オンラインの CPU の手を見せる間（端末内の対局と同じ。previous は CPU が動く前の盤面）
export function onlineCpuDelay(next, previous) {
    const { phase, events } = (previous ?? next).view;
    return delayIn(delayRange(phase), events?.at(-1)?.type);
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
        this.cancelCpu = null;
        this.seat = this.firstHumanSeat();       // 交代で遊ぶとき、いま手札を見ている席
        this.confirmed = null;                   // 受け渡しを確かめた「局と席」（手札を見せてよい所）
        this.save();
    }

    firstHumanSeat() {
        return Math.max(0, this.game.players.findIndex(p => !p.isCPU));
    }

    // 人の席の数
    get humans() {
        return this.game.players.filter(p => !p.isCPU).length;
    }

    // 画面で「あなた」にする席。人が1人ならその席。交代で遊ぶときは、手札を使う場面（クリブ・ペギング）は操作する人、数え合わせは見ていた席のまま
    viewSeat() {
        if (this.humans < 2) return this.firstHumanSeat();
        const game = this.game;
        if ((game.phase === 'crib' || game.phase === 'play') && game.actors().length > 0) this.seat = game.actors()[0];
        return this.seat;
    }

    // 交代で遊ぶとき、手札を見る人が変わったので、端末の受け渡しの確認が要るか
    needsHandoff() {
        if (this.humans < 2) return false;
        const game = this.game;
        if (game.phase !== 'crib' && game.phase !== 'play') return false;
        return this.confirmed !== `${game.round}:${this.viewSeat()}`;
    }

    confirmHandoff() {
        this.confirmed = `${this.game.round}:${this.viewSeat()}`;
    }

    getView() {
        return createGameView(this.game, this.viewSeat());
    }

    send(command) {
        const game = this.game;
        // 数え合わせの「次へ」は、いま操作できる人（人が1人なら、その人）が押す
        const seat = this.humans > 1 && game.phase === 'show' ? game.waiting()[0] : this.viewSeat();
        const before = game.persist();
        let ok;
        try {
            ok = game.applyCommand(seat, command);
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

    // 手番の CPU を、間を置いて動かす。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        this.cancelCpu = null;
        if (cpuActors(this.game).length === 0) return;
        const delay = delayIn(delayRange(this.game.phase), this.game.events.at(-1)?.type);
        if (this.stallGuard.stopped(this.game)) return;
        this.cancelCpu = Motion.afterIdle(() => {
            this.cancelCpu = null;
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
        }, delay);
    }

    save() {
        saveSlot.save(this.game, { level: this.level });
    }

    stop() {
        this.cancelCpu?.();
        this.cancelCpu = null;
    }
}
