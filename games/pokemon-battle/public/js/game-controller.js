/**
 * ローカルで遊ぶときのゲームコントローラー（あなた＝席0、CPU＝席1）
 * 画面には getView() でビューを渡し、操作は send(seat, command) で受け取る（オンライン対戦のコントローラーと同じ形）
 * 始めるときに、あなたの編成と CPU の編成を送ってから対戦に入る
 * ジムめぐりは、相手の決まった手持ち（foeTeam）を先に送る。記録に残るので、「続きから」もそのまま再現できる
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 * 待ったはない（命中と乱数の幅を見たあとに戻すと、有利になるため）
 * setup.store(game) を渡すと、記録はそちらに残す（バトルファクトリーとリーグ戦。普通の対局の「続きから」は変えない）
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { suggest, runCpuStep, isCpuTurn } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

export const CPU_STEP_DELAY_MS = 650;
const SAVE_KEY = 'pokemon-battle.save';

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players, options, team }（新しい対戦）か、保存した { players, options, commands }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.humanSeat = 0;
        this.cpuTimer = null;
        this.store = setup.store ?? ((game) => saveSlot.save(game));
        if (setup.commands) {
            this.game = Game.replay(setup.players, setup.options, setup.commands);
        } else {
            this.game = new Game(setup.players, setup.options);
            if (!this.game.applyCommand(this.humanSeat, { type: 'team', team: setup.team })) throw new Error(this.game.lastError);
            if (setup.foeTeam && !this.game.applyCommand(1 - this.humanSeat, { type: 'team', team: setup.foeTeam })) throw new Error(this.game.lastError);
        }
        // 編成の段階は CPU もすぐに済ませる
        while (this.game.phase === 'setup' && runCpuStep(this.game));
        this.save();
    }

    // 対戦の印（結果を二重に数えないため）
    get seed() {
        return this.game.options.seed;
    }

    // バトルファクトリーの対戦なら、何戦目か
    get factory() {
        return this.game.options.factory ?? null;
    }

    // リーグ戦の対戦なら、何人目か
    get league() {
        return this.game.options.league ?? null;
    }

    // ジムめぐりの対戦なら、相手の番号
    get gym() {
        return this.game.options.gym ?? null;
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    canControl(seat) {
        return seat === this.humanSeat;
    }

    send(seat, command) {
        if (!this.canControl(seat) || this.game.isOver()) return false;
        return this.apply(() => this.game.applyCommand(seat, command));
    }

    // ヒント：おすすめの手 { seat, command }。状態は変えない
    suggest() {
        const seat = this.humanSeat;
        if (!this.game.actors().includes(seat)) return null;
        const command = suggest(this.game, seat);
        return command ? { seat, command } : null;
    }

    apply(action) {
        const before = this.game.persist();
        let ok;
        try {
            ok = action();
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

    // CPU の番なら、動きが終わってから間を置いて1手打たせる。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cpuTimer?.();
        if (!isCpuTurn(this.game)) return;
        if (this.stallGuard.stopped(this.game)) return;
        this.cpuTimer = Motion.afterIdle(() => {
            const before = this.game.commands.length;
            try {
                runCpuStep(this.game);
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
        }, CPU_STEP_DELAY_MS);
    }

    save() {
        this.store(this.game);
    }

    stop() {
        this.cpuTimer?.();
    }
}
