// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * ゲームの土台：参加者・シード・操作の記録・出来事・記録からの再現
 * 子のクラスは apply(seat, command) を書く（断るときは状態を変えずに文を返し、受けたら記録する操作を返す）
 */
import { createSeed } from './random.js';

const MAX_EVENTS = 60;

export default class BaseGame {
    constructor(players, seed) {
        this.seed = (seed ?? createSeed()) >>> 0;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.commands = [];
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    isOver() {
        return !!this.state.result;
    }

    get winner() {
        const r = this.state.result;
        return r && r.winners.length === 1 ? r.winners[0] : null;
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!Number.isInteger(seat) || !this.players[seat]) return this.fail('席が正しくありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!this.actors().includes(seat)) return this.fail('あなたの番ではありません');
        const result = this.apply(seat, command);
        if (typeof result === 'string') return this.fail(result);
        this.commands.push({ playerId: seat, command: result });
        return true;
    }

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: structuredClone(this.options),
            commands: structuredClone(this.commands)
        };
    }

    static replay(players, options, commands) {
        const game = new this(players, options);
        commands.forEach((entry, index) => {
            if (!game.applyCommand(entry?.playerId, entry?.command)) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}
