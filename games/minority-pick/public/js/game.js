/**
 * 少数派えらびのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（お題の順はシードから決まる）
 *
 * phase：choose（全員がこっそり選ぶ）→ reveal（開く）→ … → end
 * picks（今の問いで選んだ答え）は、開くまで記録にもビューにも出さない
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { QUESTIONS } from './questions.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;
export const SIDES = ['a', 'b'];
export const OPTIONS = [{ key: 'length', label: '問い', values: [{ value: '10', label: '10問' }, { value: '6', label: '6問' }, { value: '15', label: '15問' }], default: '10' }];
const MAX_LOGS = 300;

export const COMMAND_FIELDS = { choose: ['side'], next: [] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, length, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const length = OPTIONS[0].values.some(v => v.value === options.length) ? options.length : OPTIONS[0].default;
        this.options = { seed, length };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, total: 0 }));
        this.order = shuffle(QUESTIONS.map((_, i) => i), this.random);
        this.rounds = Number(length);
        this.round = 0;
        this.carry = 0;
        this.history = [];      // 開いた問いの記録 { question, picks, winners, points }
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.setupRound();
    }

    setupRound() {
        this.round++;
        this.question = this.order[this.round - 1];
        this.picks = this.players.map(() => null);
        this.phase = 'choose';
        this.log(`第${this.round}問：${QUESTIONS[this.question][0]}`);
    }

    // この問いで少数派が取る点（最後の2問は2点。持ち越しを足す）
    get stake() {
        return (this.round > this.rounds - 2 ? 2 : 1) + this.carry;
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今、操作できる席。開いたあとは、人のだれでも次へ進める
    actors() {
        if (this.phase === 'end') return [];
        const all = this.players.map(p => p.id);
        if (this.phase === 'choose') return all.filter(id => this.picks[id] === null);
        const humans = this.players.filter(p => !p.isCPU).map(p => p.id);
        return humans.length ? humans : [0];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        if (!this[`do_${command.type}`](seat, recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    do_choose(seat, { side }) {
        if (this.phase !== 'choose') return this.fail('今は選べません');
        if (!SIDES.includes(side)) return this.fail('どちらかを選んでください');
        if (this.picks[seat] !== null) return this.fail('もう選んでいます');
        this.picks[seat] = side;
        if (this.picks.every(p => p !== null)) this.reveal();
        return true;
    }

    reveal() {
        const counts = SIDES.map(s => this.picks.filter(p => p === s).length);
        const minority = counts[0] === counts[1] || counts.includes(0) ? null : SIDES[counts[0] < counts[1] ? 0 : 1];
        const points = this.stake;
        const winners = minority ? this.players.filter(p => this.picks[p.id] === minority).map(p => p.id) : [];
        winners.forEach(id => { this.players[id].total += points; });
        this.carry = minority ? 0 : this.carry + 1;
        this.history.push({ question: this.question, picks: [...this.picks], winners, points });
        const [, a, b] = QUESTIONS[this.question];
        this.log(`${a} ${counts[0]}人・${b} ${counts[1]}人：${minority ? `${winners.map(id => this.players[id].name).join('・')}に ${points} 点` : '少数派なし。点は次へ持ち越し'}`);
        if (this.round >= this.rounds) {
            const best = Math.max(...this.players.map(p => p.total));
            this.winners = this.players.filter(p => p.total === best).map(p => p.id);
            this.phase = 'end';
            this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}が ${best} 点で${this.winners.length > 1 ? '引き分け' : '勝ち'}`);
            return;
        }
        this.phase = 'reveal';
    }

    do_next() {
        if (this.phase !== 'reveal') return this.fail('今は進めません');
        this.setupRound();
        return true;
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
