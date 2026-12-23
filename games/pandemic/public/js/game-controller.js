/**
 * ローカルで遊ぶときのゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send(seat, command) で受け取る（のちのオンライン対戦のコントローラーと同じ形）
 * 遊び方は2つ
 * - all：1人で全員の駒を動かす（CPU は「任せる」を押したときだけ1手打つ）
 * - team：自分の役割だけを動かし、ほかの役割は CPU が受け持つ
 * 操作のたびに { players, options, commands, mode } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { suggest, runCpuStep, isCpuTurn } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

export const CPU_STEP_DELAY_MS = 650;
export const AUTO_DELAY_MS = 700;      // 「引く」「感染」を自動で進めるまでの間
const SAVE_KEY = 'pandemic.save';
// 1手戻せる操作。札を引く前の、乱数も新しい情報も使わないアクションだけ（イベント・引く・感染・捨てるは戻せない）
const UNDOABLE = new Set(['drive', 'direct', 'charter', 'shuttle', 'dispatch', 'opsmove', 'build', 'treat', 'give', 'take', 'cure', 'retrieve', 'pass']);

const saveSlot = createSaveSlot(SAVE_KEY, {
    replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
});

export const loadSavedGame = () => saveSlot.load();
export const peekSavedGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => saveSlot.clear();

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players, options, mode } か、保存した { players, options, commands, mode }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.mode = setup.mode === 'team' ? 'team' : 'all';
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = Math.max(0, this.game.players.findIndex(p => !p.isCPU));
        this.cancelCpu = null;
        this.cancelAuto = null;
        this.save();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    // 画面から動かせる席か
    canControl(seat) {
        return this.mode === 'all' || seat === this.humanSeat;
    }

    send(seat, command) {
        if (!this.canControl(seat) || this.game.isOver()) return false;
        return this.apply(() => this.game.applyCommand(seat, command));
    }

    // 直前の操作を戻せるか
    canUndo() {
        const g = this.game;
        const last = g.commands.at(-1);
        return !!last && !g.isOver() && UNDOABLE.has(last.command.type) && ['actions', 'draw', 'discard'].includes(g.phase)
            && last.playerId === g.current && this.canControl(last.playerId);
    }

    // 直前の操作を除いた記録から作り直す（同じシードなので、山の並びは変わらない）
    undo() {
        if (!this.canUndo()) return false;
        const { players, options, commands } = this.game.persist();
        this.game = Game.replay(players, options, commands.slice(0, -1));
        this.afterChange();
        return true;
    }

    // 操作を待っている人（自分が動かせる人）の番を、CPU に1手打たせる
    // ヒント：画面から動かせる席のうち、手のある席のおすすめ { seat, command }。状態は変えない
    suggest() {
        for (const p of this.game.players) {
            if (!this.canControl(p.id)) continue;
            const command = suggest(this.game, p.id);
            if (command) return { seat: p.id, command };
        }
        return null;
    }

    assist() {
        const seat = this.game.actors().find(s => this.canControl(s));
        if (seat === undefined) return false;
        return this.apply(() => runCpuStep(this.game, seat));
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
        this.scheduleAuto();
    }

    // CPU の番なら、間を置いて1手打たせる。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        if (this.mode !== 'team' || !isCpuTurn(this.game)) return;
        if (this.stallGuard.stopped(this.game)) return;
        // 地図やカードの動きが終わってから間をおく（CPU の手が動きを追い越さない）
        this.cancelCpu = Motion.afterIdle(() => {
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
                    this.scheduleAuto();
                }
            }
        }, CPU_STEP_DELAY_MS);
    }

    // 自分が押す番の「引く」「感染」「強化」は、動かせる人が使えるイベントを持っていなければ自動で進める
    autoCommand() {
        const g = this.game;
        if (g.isOver() || !['draw', 'infect', 'epidemic', 'between'].includes(g.phase)) return null;
        if (!this.canControl(g.current) || (this.mode === 'team' && isCpuTurn(g))) return null;
        const usable = g.players.some(p => this.canControl(p.id) && g.eventsOf(p.id).some(e => g.eventWindow(e.card)));
        if (usable) return null;
        return { type: { draw: 'draw', infect: 'infect', epidemic: 'intensify', between: 'continue' }[g.phase] };
    }

    scheduleAuto() {
        this.cancelAuto?.();
        if (!this.autoCommand()) return;
        this.cancelAuto = Motion.afterIdle(() => {
            const command = this.autoCommand();
            if (command) this.send(this.game.current, command);
        }, AUTO_DELAY_MS);
    }

    save() {
        saveSlot.save(this.game, { mode: this.mode });
    }

    stop() {
        this.cancelCpu?.();
        this.cancelAuto?.();
    }
}
