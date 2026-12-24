/**
 * ならび固定のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（札の配り方はシードから決まる）
 *
 * phase：flip（全員が手札の向きを決める）→ play → 次の回の flip …… → end。回の数は人数と同じ
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { deckIds, cardName, turned } from './cards.js';
import { createRound, moveError, applyMove, scoresOfRound } from './round.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 5;
export const OPTIONS = [];
export const COMMAND_FIELDS = { flip: ['flip'], show: ['start', 'count'], scout: ['end', 'at', 'flip', 'both'] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);
export const END_TEXT = { empty: '手札を出し切りました', held: '全員が続けて取りました', long: '長く続いたので区切りました' };

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, total: 0 }));
        this.starter = Math.floor(this.random() * players.length);
        this.round = 0;
        this.rounds = players.length;
        this.last = null;           // 直前の手：{ seq, seat, type, ... }。取った札の向きは入れない
        this.lastRound = null;      // 前の回の点
        this.seq = 0;
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.deal();
    }

    deal() {
        const count = this.players.length;
        const deck = shuffle(deckIds(count), this.random);
        const each = deck.length / count;
        const hands = this.players.map((_, i) => deck.slice(i * each, (i + 1) * each).map(id => id * 2 + (this.random() < 0.5 ? 1 : 0)));
        this.round++;
        this.state = createRound(hands, (this.starter + this.round - 1) % count);
        this.ready = this.players.map(() => false);
        this.phase = 'flip';
        this.log(`第${this.round}回：${this.players[this.state.turn].name}から`);
    }

    isOver() {
        return this.phase === 'end';
    }

    get turn() {
        return this.state.turn;
    }

    actors() {
        if (this.phase === 'end') return [];
        if (this.phase === 'flip') return this.players.filter(p => !this.ready[p.id]).map(p => p.id);
        return [this.state.turn];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (!this.actors().includes(seat)) return this.fail('あなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        if (!(command.type === 'flip' ? this.doFlip(seat, recorded) : this.doMove(seat, recorded))) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    doFlip(seat, { flip }) {
        if (this.phase !== 'flip') return this.fail('今は向きを変えられません');
        if (typeof flip !== 'boolean') return this.fail('操作が正しくありません');
        if (flip) this.state.hands[seat] = this.state.hands[seat].map(turned);
        this.ready[seat] = true;
        if (this.ready.every(Boolean)) this.phase = 'play';
        return true;
    }

    doMove(seat, move) {
        if (this.phase !== 'play') return this.fail('全員が手札の向きを決めるまで待ってください');
        const error = moveError(this.state, seat, move);
        if (error) return this.fail(error);
        const r = this.state;
        const name = this.players[seat].name;
        if (move.type === 'show') {
            const cards = r.hands[seat].slice(move.start, move.start + move.count);
            const taken = r.table.length;
            this.last = { seq: ++this.seq, seat, type: 'show', cards: cards.slice(), taken };
            applyMove(r, move);
            this.log(`${name}：${cards.map(c => cardName(c).split('（')[0]).join('・')} を出した${taken ? `（場の${taken}枚を取った）` : ''}`);
        } else {
            const card = move.end === 'left' ? r.table[0] : r.table[r.table.length - 1];
            const owner = r.owner;
            this.last = { seq: ++this.seq, seat, type: 'scout', card, end: move.end, at: move.at, both: move.both };
            applyMove(r, move);
            this.log(`${name}：場の${move.end === 'left' ? '左' : '右'}端の ${cardName(card)} を取った（${this.players[owner].name}に1点）${move.both ? '。続けて出します' : ''}`);
        }
        if (r.over) this.endRound();
        return true;
    }

    endRound() {
        const { reason, seat } = this.state.over;
        const rows = scoresOfRound(this.state);
        rows.forEach((row, i) => { this.players[i].total += row.score; });
        this.lastRound = { round: this.round, reason, seat, rows };
        this.log(`第${this.round}回の終わり（${seat === null ? '' : `${this.players[seat].name}：`}${END_TEXT[reason]}）`);
        this.log(rows.map((row, i) => `${this.players[i].name} ${row.score}点`).join('、'));
        if (this.round < this.rounds) return this.deal();
        const best = Math.max(...this.players.map(p => p.total));
        this.winners = this.players.filter(p => p.total === best).map(p => p.id);
        this.phase = 'end';
        this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}が ${best} 点で${this.winners.length > 1 ? '引き分け' : '勝ち'}`);
        return undefined;
    }

    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > 300) this.logDropped += this.logs.splice(0, this.logs.length - 300).length;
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
