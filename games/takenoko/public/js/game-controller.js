/**
 * ローカル対戦（人間1人と CPU）のコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーも同じ形にする）
 * 操作のたびに { players, seed, level, commands } を保存し、「続きから」で記録から再現する
 */

import Game from './game.js';
import { createGameView } from './game-view.js';
import { chooseCommand, isCpuTurn, CPU_STYLES, normalizeLevel, suggest } from './cpu-player.js';
import { createSeed } from './random.js';
import { createSaveSlot } from './safe-storage.js';
import * as Motion from './motion/motion.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

export const CPU_STEP_DELAY_MS = 800;  // 盤面が変わる手は、見える間を置く
export const CPU_QUICK_DELAY_MS = 300; // 手番を終える・天気を選ぶなど、見た目の変わらない手
// 「続きから」の保存（キーは storage.js の接頭辞を付けた名前）。再生できない保存は load() が <キー>.broken へよける
const saveSlot = createSaveSlot('takenoko.save', {
    validate: (saved) => Array.isArray(saved?.players) && Array.isArray(saved.commands),
    replay: (saved) => Game.replay(saved.players, { seed: saved.seed }, saved.commands),
    persist: () => ({})
});

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();

    // setup: { players: [{ name, isCPU }], level, seed?, commands? } / listeners: onUpdate() / onError(message)
    constructor(setup, listeners = {}) {
        this.listeners = listeners;
        this.setup = { players: setup.players, level: normalizeLevel(setup.level), seed: setup.seed ?? createSeed() };
        this.style = CPU_STYLES[this.setup.level];
        this.game = setup.commands
            ? Game.replay(this.setup.players, { seed: this.setup.seed }, setup.commands)
            : new Game(this.setup.players, { seed: this.setup.seed });
        this.humanSeat = this.setup.players.findIndex(player => !player.isCPU);
        this.cancelCpu = null;
        this.paused = false;
        this.stalls = 0;
        this.persist();
        this.scheduleCpu(CPU_STEP_DELAY_MS);
    }

    static loadSaved() {
        return saveSlot.load();
    }

    // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
    static peekSaved() {
        return saveSlot.peek();
    }

    getView() {
        return createGameView(this.game, this.humanSeat);
    }

    // ヒント：人のおすすめの手（人の番でなければ null）
    hint() {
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

    afterMove(delay) {
        this.persist();
        this.listeners.onUpdate?.();
        this.scheduleCpu(delay);
    }

    scheduleCpu(delay = CPU_STEP_DELAY_MS) {
        this.cancelCpu?.();
        if (this.paused || !isCpuTurn(this.game)) return;
        if (this.stallGuard.stopped(this.game)) return;
        // 盤の動きが終わってから間をおく（CPU の手が動きを追い越さない）
        this.cancelCpu = Motion.afterIdle(() => this.cpuStep(), delay);
    }

    cpuStep() {
        if (this.paused || !isCpuTurn(this.game)) return;
        const count = this.game.commands.length;
        let command = null;
        try {
            command = chooseCommand(this.game, this.game.current, this.style);
            this.game.applyCommand(this.game.current, command);
        } catch (error) {
            console.warn('CPU の手で例外', error);
        }
        if (this.game.commands.length === count && ++this.stalls >= 3) {
            // 進まなければ、いちばん単純な答えで抜ける
            const turn = this.game.turnState;
            const seat = this.game.current;
            if (turn.pending) this.game.applyCommand(seat, turn.pending === 'choice' ? { type: 'weather', weather: 'sun' } : { type: 'skip' });
            else if (this.game.canEndTurn()) this.game.applyCommand(seat, { type: 'endTurn' });
        }
        if (this.game.commands.length !== count) this.stalls = 0;
        if (this.stallGuard.record(this.game, count)) this.listeners.onError?.(STALL_MESSAGE);
        // 次の手：今の手が見た目の変わらないものなら、続けて早めに
        const next = command && ['endTurn', 'weather', 'complete'].includes(command.type) ? CPU_QUICK_DELAY_MS : CPU_STEP_DELAY_MS;
        this.afterMove(next);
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

// オンラインで操作が断られたあと、自動の「手番を終える」を予約し直してよいか（state は進み具合と回数を覚える入れ物）
// つながっていない間は送り直さない（戻ると状態が届いて予約される）。進まないまま続けて断られたら、3回でやめる
export function mayRetryAuto(state, ready, view) {
    if (!ready) return false;
    if (state.autoMark !== view.commandCount) {
        state.autoMark = view.commandCount;
        state.autoFails = 0;
    }
    return ++state.autoFails <= 3;
}
