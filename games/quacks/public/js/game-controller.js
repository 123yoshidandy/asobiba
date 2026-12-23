/**
 * ローカル対戦（人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（のちのオンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 *
 * 調合は全員が同時に行うルールだが、画面では「あなた → CPU」の順に見せる
 * あなたが止めるまで CPU は引かず、止めたら CPU が一斉に1つずつ引く
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, PROFILES, suggest, normalizeLevel } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_BREW_MS = 150;     // CPU が1つ引く間隔（自分が止めたあとだけ引くので、待たせない）
const CPU_CHOICE_MS = 160;   // 占い・買い物などの選択
const SAVE_KEY = 'quacks.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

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
        this.cpuWait = null;
        this.stuck = 0;
        this.save();
    }

    // ヒント：人の番なら、おすすめの手（操作）を返す。状態は変えない
    suggest() {
        return suggest(this.game, this.humanSeat);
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
        this.afterChange();
        return true;
    }

    afterChange() {
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
    }

    // 今動かす CPU（調合では、あなたが止めるまで待つ）
    readyCpus() {
        const cpus = cpuActors(this.game);
        if (this.game.phase !== 'brew') return cpus.slice(0, 1);
        const me = this.game.players[this.humanSeat];
        return me.brew && !me.brew.done ? [] : cpus;
    }

    // CPU の手を止める（待った・ホームで盤が変わったとき）
    cancelCpu() {
        this.cpuWait?.();
        this.cpuWait = null;
    }

    // CPU を、間を置いて動かす。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu();
        if (this.readyCpus().length === 0) return;
        const delay = this.game.phase === 'brew' ? CPU_BREW_MS : CPU_CHOICE_MS;
        if (this.stallGuard.stopped(this.game)) return;
        // チップが飛ぶ動きが終わってから打つ
        this.cpuWait = Motion.afterIdle(() => {
            const progress = this.game.commands.length;
            try {
                // 調合では、まだ引いている CPU が1つずつ同時に引く
                this.readyCpus().forEach(seat => {
                    if (this.game.actors().includes(seat)) runCpuStep(this.game, seat, PROFILES[this.level]);
                });
                this.stuck = this.game.commands.length === progress ? this.stuck + 1 : 0;
                if (this.stuck >= 3) {
                    // 3回続けて進まなければ、いちばん単純な答えで抜ける
                    cpuActors(this.game).forEach(seat => runCpuStep(this.game, seat, PROFILES.random));
                    this.stuck = 0;
                }
            } catch (error) {
                console.error(error);
            } finally {
                if (this.stallGuard.record(this.game, progress)) this.listeners.onError?.(STALL_MESSAGE);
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
        this.cancelCpu();
    }
}
