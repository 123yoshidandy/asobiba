// packages/controller-kit 0.1.0 からコピーしたファイル。ここでは直さず、packages/controller-kit で直してから同期する
/**
 * 2人用の盤の、ローカル対戦（CPU 戦と、2人で1台を使う対戦）のゲームコントローラーの本体
 * 各ゲームの game-controller.js が createDuelController にゲームの部品と設定を渡して使う
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 * 操作のたびに { players, options, commands } を保存し、「続きから」で記録から再現する
 * 待った（undo）は、記録を縮めて再現し直す。CPU 戦では、自分の直前の番（undoBy が 'command' なら直前の手）から後をまとめて戻す
 */

import * as Motion from './motion/motion.js';
import { createSaveSlot } from './safe-storage.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';
import { createCpuThread } from './cpu-thread.js';
import { withClockController } from './clock-kit.js';

// Game・createGameView・cpu（cpu-player.js）はゲームのもの。saveKey は保存の名前
// cpuMoveMs は CPU が打つまでの間。undoBy は待ったの戻し方（'turn'：自分の直前の番のはじめまで / 'command'：自分の直前の手の前まで）
export function createDuelController({ Game, createGameView, cpu, saveKey, cpuMoveMs = 750, undoBy = 'turn' }) {
    const { runCpuStep, isCpuTurn, suggest } = cpu;
    const saveSlot = createSaveSlot(saveKey, {
        validate: (saved) => Array.isArray(saved?.players) && saved.players.length === 2 && Array.isArray(saved.commands), replay: (saved) => Game.replay(saved.players, saved.options ?? {}, saved.commands)
    });

    class LocalGameController {
        // CPU が進まないときに、次の予約をやめる
        stallGuard = createStallGuard();
        // CPU の読みは裏で行う（cpu-thread.js）
        cpuThread = createCpuThread();
        hintThread = createCpuThread();

        // setup: { players, options } か、保存した { players, options, commands }。listeners: onUpdate()・onError(message)
        constructor(setup, listeners = {}) {
            this.listeners = listeners;
            this.game = setup.commands
                ? Game.replay(setup.players, setup.options ?? {}, setup.commands)
                : new Game(setup.players, setup.options ?? {});
            // 人が1人なら CPU 戦。2人なら、手番の人の席から見る
            const humans = this.game.players.filter(p => !p.isCPU).map(p => p.id);
            this.humanSeats = humans;
            this.cpuWait = null;
            this.save();
        }

        get twoPlayers() {
            return this.humanSeats.length === 2;
        }

        viewSeat() {
            return this.twoPlayers ? this.game.current : this.humanSeats[0];
        }

        getView() {
            const view = createGameView(this.game, this.viewSeat());
            view.canUndo = this.undoLength() !== null;
            return view;
        }

        // ヒント：人のおすすめの手（人の番でなければ null）
        hint() {
            const seat = this.game.current;
            return this.humanSeats.includes(seat) ? suggest(this.game, seat) : null;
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
            const seat = this.game.current;
            if (this.humanSeats.includes(seat)) this.cancelHint = this.hintThread.think({ saved: game.persist(), hint: seat }, reply);
            if (!this.cancelHint) done(this.hint());
        }

        send(command) {
            const seat = this.game.current;
            if (!this.humanSeats.includes(seat) || this.game.isOver()) return false;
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

        // 待ったで残す記録の長さ。戻せないなら null
        // 番は、同じ席の操作が続いたもの。'turn' なら席が入れ替わるまでさかのぼる
        undoLength() {
            const commands = this.game.commands;
            for (let i = commands.length - 1; i >= 0; i--) {
                if (!this.humanSeats.includes(commands[i].playerId)) continue;
                if (undoBy === 'command') return i;
                let start = i;
                while (start > 0 && commands[start - 1].playerId === commands[i].playerId) start--;
                return start;
            }
            return null;
        }

        undo() {
            const keep = this.undoLength();
            if (keep === null) return false;
            this.cancelCpu();
            const { players, options, commands } = this.game.persist();
            this.game = Game.replay(players, options, commands.slice(0, keep));
            this.afterChange();
            return true;
        }

        afterChange() {
            this.save();
            this.listeners.onUpdate?.();
            this.scheduleCpu();
        }

        // CPU の手を止める（待った・ホームで盤が変わったとき）
        cancelCpu() {
            this.cpuWait?.();
            this.cpuWait = null;
        }

        // CPU の番なら、間を置いて1手打たせる。例外が出ても必ず次を予約する
        scheduleCpu() {
            this.cancelCpu();
            if (!isCpuTurn(this.game)) return;
            if (this.stallGuard.stopped(this.game)) return;
            // 駒の動きが終わってから打つ
            this.cpuWait = Motion.afterIdle(() => {
                const cancel = this.cpuThread.think({ saved: this.game.persist() }, (entry) => this.playCpu(entry));
                if (cancel) this.cpuWait = cancel;
                else this.playCpu(null);
            }, cpuMoveMs);
        }

        // CPU の手を打つ。entry は裏で決めた手（null なら、ここで読んで打つ）
        playCpu(entry) {
            const before = this.game.commands.length;
            try {
                if (!entry || !this.game.applyCommand(entry.playerId, entry.command)) runCpuStep(this.game);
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
            saveSlot.save(this.game);
        }

        stop() {
            this.cancelCpu();
            this.cpuThread.close();
            this.hintThread.close();
        }
    }

    return {
        // 持ち時間（時間切れのタイマーと、隠れている間の一時停止）は clock-kit.js
        LocalGameController: withClockController(LocalGameController),
        loadSavedGame: () => saveSlot.load(),
        peekSavedGame: () => saveSlot.peek(),   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
        clearSavedGame: () => saveSlot.clear()
    };
}
