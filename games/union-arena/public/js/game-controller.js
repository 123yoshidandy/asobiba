// 手元の対戦（自分と CPU）。操作のたびに記録を保存し、「続きから」で再現する
// 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
import Match from './match.js';
import { suggest, normalizeLevel } from './cpu-player.js';
import { CARDS, DECKS } from './cards/index.js';
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

const CPU_DELAY_MS = 800;
const SAVE_KEY = 'union-arena.save';
export const DATA = { cards: CARDS, decks: DECKS };

const slotFor = (data) => createSaveSlot(SAVE_KEY, { replay: (saved) => Match.replay(saved, data) });

export const loadSavedGame = (data = DATA) => slotFor(data).load();
export const peekSavedGame = () => slotFor(DATA).peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedGame = () => slotFor(DATA).clear();

export default class LocalGameController {
    stallGuard = createStallGuard();

    // setup: { players, options, level } か、保存した { players, options, commands, level }。listeners: onUpdate()・onError(message)
    constructor(setup, listeners = {}, data = DATA) {
        this.listeners = listeners;
        this.slot = slotFor(data);
        this.level = normalizeLevel(setup.level ?? setup.options.cpuLevel);
        this.game = setup.commands ? Match.replay(setup, data) : new Match(setup.players, setup.options, data);
        this.humanSeat = Math.max(0, this.game.players.findIndex((player) => !player.isCPU));
        this.cancelCpu = null;
        this.save();
    }

    getView() {
        return this.game.view(this.humanSeat);
    }

    // おすすめの手（人の番でなければ null）
    hint() {
        return suggest(this.game, this.humanSeat);
    }

    send(action) {
        if (!this.game.applyCommand(this.humanSeat, action)) {
            this.listeners.onError?.(this.game.lastError ?? 'その操作はできません');
            return false;
        }
        this.save();
        this.listeners.onUpdate?.();
        this.scheduleCpu();
        return true;
    }

    cpuSeat() {
        const seat = this.game.actor();
        return seat !== null && this.game.players[seat].isCPU ? seat : null;
    }

    // CPU の番なら、間を置いて1手動かし、次を予約する
    scheduleCpu() {
        this.stop();
        if (this.cpuSeat() === null || this.stallGuard.stopped(this.game)) return;
        this.cancelCpu = Motion.afterIdle(() => {
            this.cancelCpu = null;
            const before = this.game.commands.length;
            const seat = this.cpuSeat();
            try {
                if (seat !== null) this.game.applyCommand(seat, suggest(this.game, seat, this.level));
            } catch (error) {
                console.error(error);
            }
            if (this.stallGuard.record(this.game, before)) this.listeners.onError?.(STALL_MESSAGE);
            this.save();
            try {
                this.listeners.onUpdate?.();
            } finally {
                this.scheduleCpu();
            }
        }, CPU_DELAY_MS);
    }

    save() {
        this.slot.save(this.game, { level: this.level });
    }

    stop() {
        this.cancelCpu?.();
        this.cancelCpu = null;
    }
}
