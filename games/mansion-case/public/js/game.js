/**
 * 館の宝石事件の進行（札を見せ合う推理。3〜6人）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（事件と配り方はシードから決まる）
 *
 * phase：turn（手番の人が、部屋を移って尋ねるか、答える）→ show（持っている人が1枚選んで見せる）
 *        → after（手番の人が、答えるか番を終える）→ 次の人の turn → … → end
 * - 尋ねた内容は左隣から順に確かめ、持っている最初の人が1枚だけ、尋ねた人に見せる。持っていない人は飛ばす
 * - 答えは1人1回。外れた人は、以後は見せるだけ。全員が外れるか、手番が TURN_LIMIT を超えたら、勝ちなしで終わる
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { CARD_NAMES, CARD_COUNT, ROOMS, ROOM_BASE, START_ROOMS, cardsOfKind, movesFrom } from './cards.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 6;
export const TURN_LIMIT = 200;

export const COMMAND_FIELDS = { ask: ['room', 'suspect', 'tool'], show: ['card'], accuse: ['suspect', 'tool', 'room'], end: [] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

const isIn = (list, value) => Number.isInteger(value) && list.includes(value);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        const random = createRandom(seed);
        // 事件の答え（人物・道具・場所の札。場所も札の番号）
        this.solution = [0, 1, 2].map(kind => shuffle(cardsOfKind(kind), random)[0]);
        const deck = shuffle(Array.from({ length: CARD_COUNT }, (_, i) => i).filter(c => !this.solution.includes(c)), random);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, out: false, room: START_ROOMS[id], hand: []
        }));
        deck.forEach((card, i) => this.players[i % players.length].hand.push(card));
        this.players.forEach(p => p.hand.sort((a, b) => a - b));
        this.phase = 'turn';
        this.turn = 0;
        this.turnNo = 1;
        this.responder = null;
        this.events = [];
        this.winner = null;              // 席。勝ちなしは null
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.log(`事件が起きました。${this.players[0].name}の番です`);
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        if (this.phase === 'end') return [];
        return [this.phase === 'show' ? this.responder : this.turn];
    }

    // いま見せる側の人が、選べる札
    showable(seat) {
        if (this.phase !== 'show' || seat !== this.responder) return [];
        const ask = this.events.at(-1);
        return [ask.suspect, ask.tool, ROOM_BASE + ask.room].filter(card => this.players[seat].hand.includes(card));
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (!this.actors().includes(seat)) return this.fail('今はあなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { if (command[key] !== undefined && command[key] !== null) recorded[key] = command[key]; });
        if (!this[`do_${command.type}`](seat, recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    do_ask(seat, { room, suspect, tool }) {
        if (this.phase !== 'turn') return this.fail('今は尋ねられません');
        const me = this.players[seat];
        if (!isIn(movesFrom(me.room), room)) return this.fail('その部屋へは動けません');
        if (!isIn(cardsOfKind(0), suspect) || !isIn(cardsOfKind(1), tool)) return this.fail('人物と道具を選んでください');
        me.room = room;
        const cards = [suspect, tool, ROOM_BASE + room];
        const passed = [];
        let shower = null;
        for (let step = 1; step < this.players.length && shower === null; step++) {
            const other = (seat + step) % this.players.length;
            if (cards.some(card => this.players[other].hand.includes(card))) shower = other;
            else passed.push(other);
        }
        this.events.push({ t: 'ask', seat, room, suspect, tool, passed, shower, card: null });
        this.log(`${me.name}が${ROOMS[room]}で尋ねました：${CARD_NAMES[suspect]}・${CARD_NAMES[tool]}`);
        if (passed.length) this.log(`${passed.map(s => this.players[s].name).join('・')}は持っていません`);
        if (shower === null) {
            this.log('だれも持っていません');
            this.phase = 'after';
        } else {
            this.phase = 'show';
            this.responder = shower;
        }
        return true;
    }

    do_show(seat, { card }) {
        if (this.phase !== 'show') return this.fail('今は見せられません');
        if (!isIn(this.showable(seat), card)) return this.fail('尋ねられた札を選んでください');
        const ask = this.events.at(-1);
        ask.card = card;                 // 尋ねた人と見せた人のビューにだけ入れる
        this.log(`${this.players[seat].name}が${this.players[ask.seat].name}に1枚見せました`);
        this.responder = null;
        this.phase = 'after';
        return true;
    }

    do_accuse(seat, { suspect, tool, room }) {
        if (this.phase !== 'turn' && this.phase !== 'after') return this.fail('今は答えられません');
        const picked = [suspect, tool, ROOM_BASE + room];
        if (!isIn(cardsOfKind(0), suspect) || !isIn(cardsOfKind(1), tool) || !isIn(cardsOfKind(2), ROOM_BASE + room)) return this.fail('人物・道具・場所を選んでください');
        const me = this.players[seat];
        const ok = picked.every((card, i) => card === this.solution[i]);
        this.events.push({ t: 'accuse', seat, suspect, tool, room, ok });
        this.log(`${me.name}の答え：${picked.map(c => CARD_NAMES[c]).join('・')}。${ok ? '正解です' : '外れです'}`);
        if (ok) {
            this.finish(seat);
            return true;
        }
        me.out = true;
        if (this.players.every(p => p.out)) this.finish(null);
        else this.nextTurn();
        return true;
    }

    do_end() {
        if (this.phase !== 'after') return this.fail('今は番を終えられません');
        this.nextTurn();
        return true;
    }

    nextTurn() {
        this.turnNo++;
        if (this.turnNo > TURN_LIMIT) {
            this.finish(null);
            return;
        }
        do { this.turn = (this.turn + 1) % this.players.length; } while (this.players[this.turn].out);
        this.phase = 'turn';
    }

    finish(winner) {
        this.phase = 'end';
        this.responder = null;
        this.winner = winner;
        this.winners = winner === null ? [] : [winner];
        this.log(winner === null ? 'だれも当てられないまま、終わりました' : `${this.players[winner].name}の勝ちです`);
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
