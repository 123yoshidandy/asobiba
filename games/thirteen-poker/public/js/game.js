/**
 * チャイニーズポーカーの進行（役の強さは hands.js）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配りはシードから決まる）
 *
 * 局の流れ：set（全員が同時に13枚を3段に並べる）→ show（全員の手を開いて点を出す。全員が「次へ」）→ 次の局か end
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { DECK, ROWS, valueOf, foulReason, comparePair } from './hands.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const OPTIONS = [
    { key: 'rounds', label: '局数', values: [{ value: '3', label: '3局' }, { value: '5', label: '5局' }, { value: '7', label: '7局' }], default: '3' },
    { key: 'bonus', label: '役の加点', values: [{ value: 'on', label: 'あり' }, { value: 'off', label: 'なし' }], default: 'on' }
];
const MAX_LOGS = 300;

export const COMMAND_FIELDS = { set: ['rows'], next: [] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

const chosen = (option, value) => (option.values.some(v => v.value === String(value)) ? String(value) : option.default);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rounds, bonus, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, ...Object.fromEntries(OPTIONS.map(o => [o.key, chosen(o, options[o.key])])) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, score: 0 }));
        this.round = 0;
        this.winners = [];
        this.result = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.deal();
    }

    deal() {
        const deck = shuffle([...DECK], this.random);
        this.round++;
        this.phase = 'set';
        this.hands = this.players.map((_, i) => deck.slice(i * 13, i * 13 + 13));
        this.rows = this.players.map(() => null);
        this.ready = this.players.map(() => false);
        this.log(`${this.round}局目を配りました`);
    }

    isOver() {
        return this.phase === 'end';
    }

    // まだ操作していない席
    actors() {
        if (this.phase === 'end') return [];
        return this.players.map(p => p.id).filter(i => (this.phase === 'set' ? !this.rows[i] : !this.ready[i]));
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (!this.actors().includes(seat)) return this.fail('今は操作できません');
        const recorded = { type: command.type };
        if (command.type === 'set') {
            const problem = this.setProblem(seat, command.rows);
            if (problem) return this.fail(problem);
            recorded.rows = command.rows.map(row => [...row]);
            this.commands.push({ playerId: seat, command: recorded });
            this.rows[seat] = recorded.rows;
            if (this.rows.every(Boolean)) this.score();
            return true;
        }
        if (this.phase !== 'show') return this.fail('今はその操作はできません');
        this.commands.push({ playerId: seat, command: recorded });
        this.ready[seat] = true;
        if (this.ready.every(Boolean)) this.deal();
        return true;
    }

    setProblem(seat, rows) {
        if (this.phase !== 'set') return '今は並べられません';
        if (!Array.isArray(rows) || rows.length !== ROWS.length || rows.some((row, i) => !Array.isArray(row) || row.length !== ROWS[i].size)) return '前に3枚、中と後に5枚ずつ並べます';
        const cards = rows.flat();
        if (new Set(cards).size !== 13 || !cards.every(c => this.hands[seat].includes(c))) return '配られた13枚で並べます';
        return foulReason(rows);
    }

    score() {
        const bonus = this.options.bonus === 'on';
        const values = this.rows.map(rows => rows.map(valueOf));
        const delta = this.players.map(() => 0);
        const pairs = [];
        for (let a = 0; a < this.players.length; a++) {
            for (let b = a + 1; b < this.players.length; b++) {
                const r = comparePair(values[a], values[b], bonus);
                delta[a] += r.points;
                delta[b] -= r.points;
                pairs.push({ a, b, ...r });
            }
        }
        this.players.forEach((p, i) => { p.score += delta[i]; });
        this.result = { round: this.round, rows: this.rows.map(rows => rows.map(row => [...row])), delta, pairs };
        this.log(`${this.round}局目：${this.players.map((p, i) => `${p.name} ${delta[i] > 0 ? '+' : ''}${delta[i]}`).join('・')}`);
        if (this.round >= Number(this.options.rounds)) return this.finish();
        this.phase = 'show';
        return undefined;
    }

    finish() {
        const best = Math.max(...this.players.map(p => p.score));
        this.winners = this.players.filter(p => p.score === best).map(p => p.id);
        this.phase = 'end';
        this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}が${best}点で${this.winners.length > 1 ? '引き分け' : '勝ち'}`);
    }

    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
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
