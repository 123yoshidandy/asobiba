/**
 * ローカルで遊ぶときのゲームコントローラー
 * 画面には getView() でビューを渡し、操作は send(seat, command) で受け取る（オンライン対戦のコントローラーと同じ形）
 * 遊び方は2つ
 * - team：自分の役割だけを動かし、ほかの役割は CPU が受け持つ（CPU は手番でなくても水を分ける）
 * - all：1人で全員の駒を動かす
 * 操作のたびに { players, options, commands, mode } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { GEAR_CARDS, ROLE_BY_KEY } from './data.js';
import { createGameView } from './game-view.js';
import { suggest, runCpuStep, isCpuTurn } from './cpu-player.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

export const CPU_STEP_DELAY_MS = 600;
export const STORM_DELAY_MS = 750;     // 嵐のカードを自動で引くまでの間
const SAVE_KEY = 'forbidden-desert.save';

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
        this.mode = setup.mode === 'all' ? 'all' : 'team';
        this.game = setup.commands
            ? Game.replay(setup.players, setup.options, setup.commands)
            : new Game(setup.players, setup.options);
        this.humanSeat = Math.max(0, this.game.players.findIndex(p => !p.isCPU));
        this.cancelCpu = null;
        this.cancelStorm = null;
        this.held = false;      // シートやマス選びを開いている間は、先へ進めない
        this.stopped = false;
        this.save();
    }

    getView() {
        return createGameView(this.game, this.mode === 'all' ? this.game.current : this.humanSeat);
    }

    // 画面から動かせる席か
    canControl(seat) {
        return this.mode === 'all' || seat === this.humanSeat;
    }

    send(seat, command) {
        if (!this.canControl(seat) || this.game.isOver()) return false;
        return this.apply(() => this.game.applyCommand(seat, command));
    }

    // ヒント：手番の人を動かせるなら、そのおすすめ { seat, command }。状態は変えない
    suggest() {
        const seat = this.game.current;
        if (!this.canControl(seat)) return null;
        const command = suggest(this.game, seat);
        return command ? { seat, command } : null;
    }

    canUndo() {
        return this.canControl(this.game.current) && this.game.canUndo();
    }

    // 待った：最後の操作を取り消す
    undo() {
        if (!this.canUndo()) return false;
        this.game = this.game.undo();
        this.afterChange();
        return true;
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
        this.scheduleStorm();
    }

    // CPU の番（か、手番でない CPU の仲間が水を分けるとき）なら、間を置いて1手打たせる。例外が出ても必ず次を予約する
    scheduleCpu() {
        this.cancelCpu?.();
        if (this.held || this.mode !== 'team' || !isCpuTurn(this.game)) return;
        if (this.stallGuard.stopped(this.game)) return;
        this.cancelCpu = Motion.afterIdle(() => {
            const before = this.game.commands.length;
            try {
                if (!runCpuStep(this.game)) this.game.applyCommand(this.game.current, { type: this.game.phase === 'storm' ? 'storm' : 'pass' });
            } catch (error) {
                console.error(error);
            } finally {
                if (this.stallGuard.record(this.game, before)) this.listeners.onError?.(STALL_MESSAGE);
                this.save();
                try {
                    this.listeners.onUpdate?.();
                } finally {
                    this.scheduleCpu();
                    this.scheduleStorm();
                }
            }
        }, CPU_STEP_DELAY_MS);
    }

    // 自分が動かす人の嵐のカードは、間を置いて自動で引く
    scheduleStorm() {
        this.cancelStorm?.();
        const g = this.game;
        if (g.isOver() || g.phase !== 'storm' || !this.canControl(g.current) || g.players[g.current].isCPU || g.launchReady()) return;
        // 嵐の間に使える水や装備があるなら、使う暇を残して「嵐を引く」を押してもらう
        if (this.held || this.stormHelp()) return;
        this.cancelStorm = Motion.afterIdle(() => {
            if (this.game.phase === 'storm' && !this.game.isOver()) this.send(this.game.current, { type: 'storm' });
        }, STORM_DELAY_MS);
    }

    // この画面から動かせる人に、嵐の間に役立つ水や装備があるか
    stormHelp() {
        const g = this.game;
        if (g.isOver() || g.phase !== 'storm') return false;
        const ok = (seat, command) => !g.commandError(seat, command);
        return g.players.some(p => this.canControl(p.id) && !p.isCPU && (
            g.players.some(q => ok(p.id, { type: 'water', to: q.id }))
            || p.gear.some(card => {
                const kind = GEAR_CARDS[card];
                if (kind === 'shield' || kind === 'jetpack') return true;
                if (kind === 'reserve') return g.players.some(q => q.tile === p.tile && q.water < ROLE_BY_KEY[q.role].water);
                if (kind === 'blaster') return g.reach(p.id).some(at => ok(p.id, { type: 'gear', card, at }));
                return false;
            })
        ));
    }

    // 画面がシートやマス選びを開いている間（true）は自動で進めず、閉じたら続ける
    hold(held) {
        if (this.stopped || held === this.held) return;
        this.held = held;
        if (held) {
            this.cancelCpu?.();
            this.cancelStorm?.();
        } else {
            this.scheduleCpu();
            this.scheduleStorm();
        }
    }

    save() {
        saveSlot.save(this.game, { mode: this.mode });
    }

    stop() {
        this.stopped = true;
        this.cancelCpu?.();
        this.cancelStorm?.();
    }
}
