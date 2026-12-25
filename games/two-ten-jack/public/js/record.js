// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * 操作の記録と再現の土台（DOM に触れない）
 * ゲームは applyCommand(席, 操作) → handle(席, 操作) で受け付ける。handle は、断るときは状態を変えない
 */

import { createRandom, createSeed } from './random.js';

export default class RecordedGame {
    constructor(players, options, { min, max }) {
        if (players.length < min || players.length > max) throw new Error(`人数は${min}〜${max}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.phase = null;
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
    }

    isOver() {
        return this.phase === 'end';
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.players[seat]) return this.fail('参加していません');
        const fields = command && typeof command === 'object' ? this.constructor.COMMAND_FIELDS : null;
        if (!fields || !Object.hasOwn(fields, command.type)) return this.fail('今はその操作はできません');
        const clean = { type: command.type };
        for (const key of fields[command.type]) {
            if (command[key] !== undefined && command[key] !== null) clean[key] = command[key];
        }
        if (!this.handle(seat, clean)) return false;
        this.commands.push({ playerId: seat, command: clean });
        return true;
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > 200) this.logDropped += this.logs.splice(0, this.logs.length - 200).length;
    }

    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    // ビューに入れる、since より後の履歴
    logView(since = 0) {
        return { logs: this.logs.slice(Math.max(0, since - this.logDropped)), logCount: this.logTotal };
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    static replay(players, options, commands) {
        const game = new this(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}
