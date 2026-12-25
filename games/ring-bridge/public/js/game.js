/**
 * 対局の進行（DOM に依存しない。ブラウザ・テスト・オンライン対戦のサーバーで共通）
 * 盤の形と手の決まりは rules.js。ここは席の対応・記録・出来事を受け持つ
 * 受け付けた操作を commands に記録し、Game.replay で同じ対局を再現する（乱数は使わない）
 */

import { createState, commandError, step, legalCommands, describe, COMMAND_FIELDS, BOARD_CHOICES, SWAP_CHOICES, REASON_TEXT } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export { COMMAND_FIELDS };

class Game {
    // players: [{ name, isCPU, cpuLevel }]。先手の席は options.firstSeat（既定は席0）。options.board は盤の一辺（'5'・'6'）、options.swap は交換の決まり（'off'・'on'）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.options.board = BOARD_CHOICES.includes(options.board) ? options.board : BOARD_CHOICES[0];
        this.options.swap = SWAP_CHOICES.includes(options.swap) ? options.swap : SWAP_CHOICES[0];
        this.state = createState(this.options.board, this.options.swap);
        this.current = this.firstSeat;
        this.phase = 'play';        // play・end
        this.winner = null;         // 勝った席（引き分けは null）
        this.reason = null;
        this.ply = 0;               // 受け付けた操作の数
        this.lastMove = null;       // { seat, command }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    // その席の手番の番号（1：先手、2：後手）
    seatColor(seat) {
        return seat === this.firstSeat ? 1 : 2;
    }

    seatOf(color) {
        return color === 1 ? this.firstSeat : 1 - this.firstSeat;
    }

    // 手番の人の合法手
    legal(seat = this.current) {
        return this.isOver() || seat !== this.current ? [] : legalCommands(this.state);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        const error = commandError(this.state, command);
        if (error) return this.fail(error);
        const record = { type: command.type };
        COMMAND_FIELDS[command.type].forEach((key) => { record[key] = structuredClone(command[key]); });
        const before = this.state;
        const state = step(before, record);
        // 交換：黒と白の持ち主が入れ替わる
        if (record.type === 'swap') this.firstSeat = 1 - this.firstSeat;
        this.state = state;
        this.ply++;
        this.commands.push({ playerId, command: record });
        this.lastMove = { seat: playerId, command: structuredClone(record) };
        this.log(`${this.players[playerId].name}：${describe(before, record)}`);
        this.pushEvent({ type: 'act', seat: playerId, command: structuredClone(record) });
        if (state.over) this.finish(state.winner ? this.seatOf(state.winner) : null, state.reason);
        else this.current = this.seatOf(state.turn);
        return true;
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.winner = winner;
        this.reason = reason;
        const text = REASON_TEXT[reason] ?? '';
        this.log(winner === null ? `引き分け（${text}）` : `終わり：${this.players[winner].name}の勝ち（${text}）`);
        this.pushEvent({ type: 'end', winner, reason });
    }

    // これまでに記録した行の数（前を捨てても減らない）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    pushEvent(event) {
        this.events.push({ ...event, seq: ++this.eventSeq });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU, cpuLevel: p.cpuLevel })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
