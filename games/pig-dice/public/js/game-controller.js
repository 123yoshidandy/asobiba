/**
 * ローカルのゲーム（1人で遊ぶか、人間1人と CPU）のゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（のちのオンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 * 終わったら、勝ち負けと巡数を記録に足す（終わった時点で途中経過を消すので、二重には数えない）
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, cpuActors, suggest, PROFILES, normalizeLevel } from './cpu-player.js';
import { addRecord } from './records.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';
import { createCpuThread } from './cpu-thread.js';

const CPU_DELAY_MS = [650, 900];    // CPU が振る・止めるまでの間（毎回少しずつ違う）
const CPU_AFTER_TURN_MS = 450;      // 手番が CPU に移ったときは、前の人の結果を見せる分だけ長く待つ
const SAVE_KEY = 'pig-dice.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();
    // CPU の読みは裏で行う（cpu-thread.js）
    cpuThread = createCpuThread();
    hintThread = createCpuThread();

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
        this.warmCpu();
        this.save();
    }

    // つよいは、最初の手の前に勝つ確率の表を作る。対局を始めたときに裏で作っておき、CPU の番で待たせない
    warmCpu() {
        if (this.level !== 'strong' || this.game.isOver() || !this.game.players.some(p => p.isCPU)) return;
        const { variant, target } = this.game.options;
        this.cpuThread.think({ warm: { variant, target } }, () => {});
    }

    // ヒント：人のおすすめの手（人の番でなければ null）
    hint() {
        return suggest(this.game, this.humanSeat);
    }

    // ヒントを裏で読んで done に渡す（答えは hint() と同じ）。読む間に局面が変わったら渡さない
    requestHint(done) {
        this.cancelHint?.();
        this.cancelHint = null;
        const game = this.game;
        const length = game.commands.length;
        const last = this.lastHint;
        if (last?.game === game && last.length === length && !game.isOver()) return done(last.command);
        const reply = (answer) => {
            if (this.game !== game || game.commands.length !== length || game.isOver()) return;
            const command = answer ?? this.hint();
            this.lastHint = { game, length, command };
            done(command);
        };
        this.cancelHint = this.hintThread.think({ saved: game.persist(), hint: this.humanSeat }, reply);
        if (!this.cancelHint) done(this.hint());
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

    // 手番の CPU を、間を置いて1手ずつ動かす。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu();
        if (cpuActors(this.game).length === 0) return;
        const [min, max] = CPU_DELAY_MS;
        const last = this.game.events.at(-1);
        // 間の揺れは、手数から決める（乱数は使わない）
        const jitter = ((this.game.commands.length * 37) % 100) / 100;
        const delay = min + jitter * (max - min) + (last?.type === 'turn' && this.game.commands.length > 0 ? CPU_AFTER_TURN_MS : 0);
        if (this.stallGuard.stopped(this.game)) return;
        // サイコロの転がりが終わってから打つ
        this.cpuWait = Motion.afterIdle(() => {
            const cancel = this.cpuThread.think({ saved: this.game.persist(), level: this.level }, (entry) => this.playCpu(entry));
            if (cancel) this.cpuWait = cancel;
            else this.playCpu(null);
        }, delay);
    }

    // CPU の手を打つ。entry は裏で決めた手（null なら、ここで読んで打つ）
    playCpu(entry) {
        const before = this.game.commands.length;
        try {
            if (!entry || !this.game.applyCommand(entry.playerId, entry.command)) {
                const seat = cpuActors(this.game)[0];
                if (seat !== undefined) runCpuStep(this.game, seat, PROFILES[this.level]);
            }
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
                variant: this.game.options.variant,
                rounds: this.game.round,
                score: me.total,
                opponents: this.game.players.length - 1,
                level: this.level,
                won: this.game.winners.includes(this.humanSeat)
            });
            this.listeners.onRecord?.(record);
        }
    }

    stop() {
        this.cancelCpu();
        this.cpuThread.close();
        this.hintThread.close();
    }
}
