/**
 * CPU 対戦のコントローラー
 * 画面には getView() でビューを渡し、操作は send() で受け取る（オンライン対戦のコントローラーと同じ形）
 */

import Game, { RULES_VERSION } from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, actingPlayerId, minimalAnswer, suggest, normalizeLevel } from './cpu-player.js';
import { createSeed } from './random.js';
import * as Motion from './motion/motion.js';
import { STALL_MESSAGE, createStallGuard } from './cpu-levels.js';
import { createSaveSlot } from './safe-storage.js';
import { createCpuThread } from './cpu-thread.js';

const CPU_STEP_DELAY_MS = 650; // CPU の手は1手ずつ間を置いて見せる（場が変わった手のあと）
const CPU_QUICK_DELAY_MS = 300; // 山札を探す・選ぶなど、見た目が変わらない手のあと
const VISUAL_EVENTS = new Set(['bench', 'evolve', 'energy', 'trainer', 'attack', 'knockout', 'switch', 'coin', 'prize']);
const CPU_SETUP_DELAY_MS = 250;
const HUMAN = 0;
const SAVE_KEY = 'pokemon-card-game:cpu-game'; // 途中の CPU 戦（名前・デッキ・シード・強さ・操作の記録）

// 保存した途中の CPU 戦（なければ null）
const saveSlot = createSaveSlot(SAVE_KEY, {
    validate: (saved) => Array.isArray(saved?.decks) && Array.isArray(saved.commands),
    replay: (saved) => Game.replay(playersOf(saved.name), { seed: saved.seed, decks: saved.decks, rules: saved.rules, level: normalizeLevel(saved.level) }, saved.commands),
    isOver: (game) => game.phase === 'end',
    persist: () => ({})
});

export const loadSavedCpuGame = () => saveSlot.load();
export const peekSavedCpuGame = () => saveSlot.peek();   // 再生せずに読む（タイトルで「続きから」を出すか決めるとき）
export const clearSavedCpuGame = () => saveSlot.clear();

const playersOf = (name) => [{ name, isCPU: false }, { name: 'CPU', isCPU: true }];

const STALL_LIMIT = 3; // CPU の手が進まないことがこの回数続いたら、最小の答えか「番を終える」で抜ける

export default class LocalGameController {
    // CPU が進まないときに、次の予約をやめる
    stallGuard = createStallGuard();
    // 「つよい」の読みは裏で行う（cpu-thread.js・cpu-worker.js）
    cpuThread = createCpuThread();

    // decks: [自分のデッキ, CPU のデッキ]（カードIDの配列） / listeners: onUpdate() / onError(message)
    // commands を渡すと、その記録から途中の対戦を作り直す（続きから）
    constructor({ name, decks, seed = createSeed(), commands = null, rules = commands ? 1 : RULES_VERSION, level }, listeners = {}) {
        this.listeners = listeners;
        this.name = name;
        this.options = { seed, decks, rules, level: normalizeLevel(level) };
        this.players = playersOf(name);
        if (commands) {
            this.game = Game.replay(this.players, this.options, commands);
        } else {
            this.game = new Game(this.players, this.options);
            this.game.setup();
        }
        this.save();
        this.cancelCpu = null;
        this.scheduleCpu();
    }

    getView() {
        return createGameView(this.game, HUMAN);
    }

    // ヒント：自分の番（選択待ちでない）なら、おすすめの操作を返す（記録は変えない）。そうでなければ null
    hint() {
        return suggest(this.game, HUMAN);
    }

    send(command) {
        let accepted;
        try {
            accepted = this.game.applyCommand(HUMAN, command);
        } catch (error) {
            // カードの処理の例外で止まらないように、記録から作り直して、その操作の前に戻す
            console.error(error);
            this.game = Game.replay(this.players, this.options, this.game.commands);
            this.listeners.onError?.('その操作はできませんでした');
            this.listeners.onUpdate?.();
            this.scheduleCpu();
            return false;
        }
        this.save();
        if (!accepted) {
            this.listeners.onError?.(this.game.lastError);
            return false;
        }
        this.listeners.onUpdate?.();
        this.scheduleCpu();
        return true;
    }

    scheduleCpu() {
        this.cancelCpu?.();
        this.cancelCpu = null;
        const playerId = actingPlayerId(this.game);
        if (playerId === null || !this.game.players[playerId].isCPU) return;
        const delay = this.game.phase === 'setup' ? CPU_SETUP_DELAY_MS : this.lastStepVisual === false ? CPU_QUICK_DELAY_MS : CPU_STEP_DELAY_MS;
        if (this.stallGuard.stopped(this.game)) return;
        // 場の演出（カードが飛ぶなど）が終わってから、間を置いて打つ
        this.cancelCpu = Motion.afterIdle(() => {
            // 「つよい」は裏で決める。Worker が使えなければ、ここで読んで打つ
            if (this.options.level === 'strong') {
                const saved = { players: this.players, options: this.options, commands: this.game.commands };
                const cancel = this.cpuThread.think({ saved }, entry => this.playCpu(entry));
                if (cancel) {
                    this.cancelCpu = cancel;
                    return;
                }
            }
            this.playCpu(null);
        }, delay);
    }

    // CPU の手を打つ。entry は裏で決めた手（null なら、ここで読んで打つ）
    playCpu(entry) {
        // どこで例外が出ても、必ず次の手を予約する（対戦が止まらないように）
        const before = this.game.commands.length;
        try {
            this.stepCpu(entry);
        } catch (error) {
            console.error(error);
        } finally {
            if (this.stallGuard.record(this.game, before)) this.listeners.onError?.(STALL_MESSAGE);
            try {
                this.listeners.onUpdate?.();
            } finally {
                this.scheduleCpu();
            }
        }
    }

    // 操作のたびに保存する（タブが読み直されても、続きから遊べるように）。決着したら消す
    save() {
        saveSlot.save(this.game, { name: this.name, decks: this.options.decks, seed: this.options.seed, rules: this.options.rules, level: this.options.level, commands: this.game.commands });
    }

    stepCpu(entry = null) {
        const before = this.game.commands.length;
        const seq = this.game.eventSeq;
        try {
            const { playerId: seat, ...command } = entry ?? {};
            if (!entry || !this.game.applyCommand(seat, command)) runCpuStep(this.game);
        } catch (error) {
            console.error(error);
        }
        this.stalls = this.game.commands.length === before ? (this.stalls ?? 0) + 1 : 0;
        this.save();
        this.lastStepVisual = this.game.events.some(event => event.seq > seq && VISUAL_EVENTS.has(event.type));
        if (this.stalls < STALL_LIMIT) return;
        this.stalls = 0;
        const playerId = actingPlayerId(this.game);
        if (playerId === null) return;
        const prompt = this.game.pendingPrompt;
        this.game.applyCommand(playerId, prompt ? { type: 'answer', answer: minimalAnswer(prompt) } : { type: 'endTurn' });
    }

    stop() {
        this.cancelCpu?.();
        this.cancelCpu = null;
        this.cpuThread.close();
    }
}
