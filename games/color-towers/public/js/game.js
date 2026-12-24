/**
 * 対局の進行（DOM に依存しない。ブラウザ・テスト・オンライン対戦のサーバーで共通）
 * 盤の形と手の決まりは rules.js。ここは席と色の対応・記録・引き分け・出来事を受け持つ
 * 受け付けた操作を commands に記録し、Game.replay で同じ対局を再現する（乱数は使わない）
 */

import {
    createState, commandError, applyTo, legalCommands, stepOf, positionKey, describe, COMMAND_FIELDS, MAX_TURNS, MATCH_CHOICES, REASON_LOG
} from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export { COMMAND_FIELDS };

class Game {
    // players: [{ name, isCPU, cpuLevel }]。色1（先手）の席は options.firstSeat（既定は席0）。先手（黒）の盤は 2・3
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.options.match = MATCH_CHOICES.includes(Number(options.match)) ? Number(options.match) : 1;
        this.state = createState(this.options.match);
        this.current = this.firstSeat;
        this.phase = 'play';        // play・end
        this.winner = null;         // 勝った席（引き分けは null）
        this.reason = null;
        this.ply = 0;               // 受け付けた操作の数
        this.turns = 0;             // 手番が相手に移った回数
        this.seen = new Map();      // 局面の出た回数
        this.lastMove = null;       // { seat, command }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.countPosition();
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    // その席の色（1：先手、2：後手）
    seatColor(seat) {
        return seat === this.firstSeat ? 1 : 2;
    }

    seatOf(color) {
        return color === 1 ? this.firstSeat : 1 - this.firstSeat;
    }

    step() {
        return this.isOver() ? null : stepOf(this.state);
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
        this.state = applyTo(before, record);
        this.ply++;
        this.commands.push({ playerId, command: record });
        const from = record.type === 'next' ? undefined : before.board.indexOf((before.turn - 1) * 8 + record.color + 1);
        this.lastMove = { seat: playerId, from, command: structuredClone(record) };
        this.log(`${this.players[playerId].name}：${describe(before, record)}`);
        this.pushEvent({ type: 'act', seat: playerId, command: structuredClone(record) });
        this.advance();
        return true;
    }

    // 手のあと：勝ち負け・引き分けを調べて、次の手番にする
    advance() {
        const { state } = this;
        if (state.over) return this.finish(this.seatOf(state.winner), state.reason);
        if (state.winner) this.log(`${state.round}局目は${this.players[this.seatOf(state.winner)].name}が取りました（${state.score[state.winner - 1]}点）`);
        const next = this.seatOf(state.turn);
        if (next !== this.current) this.turns++;
        this.current = next;
        if (this.countPosition() >= 3) return this.finish(null, 'repeat');
        if (MAX_TURNS && this.turns >= MAX_TURNS) return this.finish(null, 'limit');
        return undefined;
    }

    countPosition() {
        const key = positionKey(this.state);
        if (key === null) return 0;
        const count = (this.seen.get(key) ?? 0) + 1;
        this.seen.set(key, count);
        return count;
    }

    repeatCount() {
        const key = positionKey(this.state);
        return key === null ? 0 : this.seen.get(key) ?? 0;
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.winner = winner;
        this.reason = reason;
        const text = REASON_LOG[reason] ?? '';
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
