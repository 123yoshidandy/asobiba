// packages/controller-kit 0.1.0 からコピーしたファイル。ここでは直さず、packages/controller-kit で直してから同期する
/**
 * 人間1人と CPU のローカル対戦（札・タイルの卓）のゲームコントローラーの本体。待ったと持ち時間はない
 * 各ゲームの game-controller.js が createTableController にゲームの部品と設定を渡して使う
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands, level } を保存し、「続きから」で記録から再現する
 */

import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';

// Game・createGameView・cpu（cpu-player.js）はゲームのもの。saveKey は保存の名前。cpuDelayMs は CPU が打つまでの間
export function createTableController({ Game, createGameView, cpu, saveKey, cpuDelayMs = 850 }) {
    const { runCpuStep, cpuActors, normalizeLevel, suggest, PROFILES } = cpu;
    const saveSlot = createSaveSlot(saveKey, {
        replay: (saved) => Game.replay(saved.players, saved.options, saved.commands)
    });

    class LocalGameController {
        // CPU が進まないときに、次の予約をやめる
        stallGuard = createStallGuard();

        // setup: { players, options, level } か、保存した { players, options, commands, level }。listeners: onUpdate()・onError(message)
        constructor(setup, listeners = {}) {
            this.listeners = listeners;
            this.level = normalizeLevel(setup.level);
            this.game = setup.commands
                ? Game.replay(setup.players, setup.options, setup.commands)
                : new Game(setup.players, setup.options);
            this.humanSeat = Math.max(0, this.game.players.findIndex(p => !p.isCPU));
            this.cancelCpu = null;
            this.save();
        }

        getView() {
            return createGameView(this.game, this.humanSeat);
        }

        // おすすめの手（人の番でなければ null）
        hint() {
            return suggest(this.game, this.humanSeat);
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
            this.save();
            this.listeners.onUpdate?.();
            this.scheduleCpu();
            return true;
        }

        // 動かす CPU を、間を置いて動かす。例外が出ても必ず次を予約する
        scheduleCpu() {
            this.stop();
            if (cpuActors(this.game)[0] === undefined) return;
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
            }, cpuDelayMs);
        }

        save() {
            saveSlot.save(this.game, { level: this.level });
        }

        stop() {
            this.cancelCpu?.();
            this.cancelCpu = null;
        }
    }

    return {
        LocalGameController,
        loadSavedGame: () => saveSlot.load(),
        peekSavedGame: () => saveSlot.peek(),   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
        clearSavedGame: () => saveSlot.clear()
    };
}
