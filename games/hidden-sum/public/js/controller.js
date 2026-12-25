// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * 端末の中の対戦（CPU 戦と、2人で1台）のコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンラインのコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 */
import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

export function createController({ Game, createGameView, runCpuStep, isCpuTurn, PROFILES, suggest, normalizeLevel, saveKey, delay }) {
    const saveSlot = createSaveSlot(saveKey, {
        replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
    });

    class LocalGameController {
        stallGuard = createStallGuard();

        // setup: { players, options, level } か、保存した { players, options, commands, level }。listeners: onUpdate()・onError(message)
        constructor(setup, listeners = {}) {
            this.listeners = listeners;
            this.level = normalizeLevel(setup.level);
            this.game = setup.commands
                ? Game.replay(setup.players, setup.options, setup.commands)
                : new Game(setup.players, setup.options);
            this.humanSeats = this.game.players.filter(p => !p.isCPU).map(p => p.id);
            this.cpuWait = null;
            this.save();
        }

        // 2人で1台なら、手番の人の席から見る
        viewSeat() {
            return this.humanSeats.length > 1 ? this.game.current ?? this.humanSeats[0] : this.humanSeats[0];
        }

        getView() {
            return createGameView(this.game, this.viewSeat());
        }

        suggest() {
            const seat = this.game.current;
            return this.humanSeats.includes(seat) ? suggest(this.game, seat) : null;
        }

        send(command) {
            const seat = this.game.current;
            if (!this.humanSeats.includes(seat)) return false;
            if (!this.game.applyCommand(seat, command)) {
                this.listeners.onError?.(this.game.lastError ?? 'その操作はできません');
                return false;
            }
            this.save();
            this.listeners.onUpdate?.();
            this.scheduleCpu();
            return true;
        }

        cancelCpu() {
            this.cpuWait?.();
            this.cpuWait = null;
        }

        // CPU の番なら、間を置いて打たせる。例外が出ても必ず次を予約する
        scheduleCpu() {
            this.cancelCpu();
            if (this.paused || !isCpuTurn(this.game)) return;
            if (this.stallGuard.stopped(this.game)) return;
            this.cpuWait = Motion.afterIdle(() => {
                const before = this.game.commands.length;
                try {
                    runCpuStep(this.game, PROFILES[this.level]);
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
            this.cancelCpu();
        }

        pause() {
            this.paused = true;
            this.stop();
        }

        resume() {
            this.paused = false;
            this.scheduleCpu();
        }
    }

    return {
        Controller: LocalGameController,
        loadSavedGame: () => saveSlot.load(),
        peekSavedGame: () => saveSlot.peek(),
        clearSavedGame: () => saveSlot.clear()
    };
}
