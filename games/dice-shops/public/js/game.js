/**
 * さいころ六軒のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（目と札の並びはシードから決まる）
 *
 * 店は 0〜5（画面では 1〜6。同じ番号の目を置く）。店に置いた数 counts は、席の順に並べ、最後がだれのものでもない白
 * phase：roll → place → …（全員のサイコロがなくなったら精算）→ roundEnd / end
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const OPTIONS = [];
export const SHOPS = 6;
export const DICE = 8;
export const ROUNDS = 4;
export const MIN_SHOP = 5;   // 店に並べる金額の下限（万）
// 金額の札の枚数（金額：枚数）。54枚
export const NOTE_COUNTS = { 1: 6, 2: 8, 3: 8, 4: 6, 5: 6, 6: 5, 7: 5, 8: 5, 9: 5 };
export const NOTES = Object.entries(NOTE_COUNTS).flatMap(([v, n]) => Array(n).fill(Number(v)));
export const whiteDice = (count) => (count === 2 ? 4 : count === 3 ? 2 : 0);

export const COMMAND_FIELDS = { roll: [], place: ['face'], next: [] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

// 店の受け取り：同じ数の人は全員外れ、残りが多い順に、大きい札から受け取る。awards は [{ who, value }]
export function payout(counts, notes) {
    const order = counts.map((n, who) => ({ who, n }))
        .filter(e => e.n > 0 && counts.filter(m => m === e.n).length === 1)
        .sort((a, b) => b.n - a.n);
    return order.slice(0, notes.length).map((e, i) => ({ who: e.who, value: notes[i] }));
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, money: 0, notes: 0, dice: 0, white: 0 }));
        this.deck = shuffle([...NOTES], this.random);
        this.first = Math.floor(this.random() * this.players.length);
        this.round = 0;
        this.rolled = null;         // { own: [目], white: [目] }
        this.last = null;           // 直前に置いた手：{ seq, seat, face, own, white }
        this.seq = 0;
        this.lastRound = null;
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.setupRound();
    }

    setupRound() {
        this.round++;
        this.shops = Array.from({ length: SHOPS }, () => {
            const notes = [];
            while (notes.reduce((a, b) => a + b, 0) < MIN_SHOP && this.deck.length) notes.push(this.deck.pop());
            return { notes: notes.sort((a, b) => b - a), counts: Array(this.players.length + 1).fill(0) };
        });
        this.players.forEach(p => { p.dice = DICE; p.white = whiteDice(this.players.length); });
        this.turn = (this.first + this.round - 1) % this.players.length;
        this.phase = 'roll';
        this.log(`第${this.round}回戦：${this.players[this.turn].name}から`);
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今、操作する席。回の区切りは、人のだれでも次へ進める
    actors() {
        if (this.phase === 'end') return [];
        if (this.phase === 'roundEnd') {
            const humans = this.players.filter(p => !p.isCPU).map(p => p.id);
            return humans.length ? humans : [this.turn];
        }
        return [this.turn];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        // 「次へ」は、席が CPU に替わったあとの再現でも通るように、どの席からも受け付ける
        if (command.type !== 'next' && seat !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        if (!this[`do_${command.type}`](seat, recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    do_roll(seat) {
        if (this.phase !== 'roll') return this.fail('今は振れません');
        const p = this.players[seat];
        const roll = (n) => Array.from({ length: n }, () => Math.floor(this.random() * SHOPS)).sort((a, b) => a - b);
        this.rolled = { own: roll(p.dice), white: roll(p.white) };
        this.phase = 'place';
        return true;
    }

    do_place(seat, { face }) {
        if (this.phase !== 'place') return this.fail('先にサイコロを振ってください');
        const own = this.rolled.own.filter(f => f === face).length;
        const white = this.rolled.white.filter(f => f === face).length;
        if (!own && !white) return this.fail('その目は出ていません');
        const p = this.players[seat];
        const counts = this.shops[face].counts;
        counts[seat] += own;
        counts[this.players.length] += white;
        p.dice -= own;
        p.white -= white;
        this.rolled = null;
        this.last = { seq: ++this.seq, seat, face, own, white };
        this.log(`${p.name}：${face + 1}番の店に${own}個${white ? `と白${white}個` : ''}`);
        const count = this.players.length;
        for (let i = 1; i <= count; i++) {
            const next = this.players[(seat + i) % count];
            if (next.dice + next.white > 0) {
                this.turn = next.id;
                this.phase = 'roll';
                return true;
            }
        }
        this.settle();
        return true;
    }

    settle() {
        const shops = this.shops.map(shop => {
            const awards = payout(shop.counts, shop.notes);
            for (const { who, value } of awards) {
                const p = this.players[who];
                if (!p) continue;   // 白が受け取る札は、だれのものにもならない
                p.money += value;
                p.notes++;
            }
            // 残った札は、山の下へ戻す
            const rest = [...shop.notes];
            awards.forEach(a => rest.splice(rest.indexOf(a.value), 1));
            this.deck.unshift(...rest);
            return { notes: [...shop.notes], counts: [...shop.counts], awards };
        });
        this.lastRound = { round: this.round, shops };
        const gains = this.players.map(p => shops.reduce((s, shop) => s + shop.awards.filter(a => a.who === p.id).reduce((t, a) => t + a.value, 0), 0));
        this.lastRound.gains = gains;
        this.log(`第${this.round}回戦の受け取り：${this.players.map((p, i) => `${p.name} ${gains[i]}万`).join('、')}`);
        if (this.round >= ROUNDS) {
            const rank = (p) => p.money * 100 + p.notes;
            const best = Math.max(...this.players.map(rank));
            this.winners = this.players.filter(p => rank(p) === best).map(p => p.id);
            this.phase = 'end';
            this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}が ${this.players[this.winners[0]].money}万で${this.winners.length > 1 ? '引き分け' : '勝ち'}`);
            return;
        }
        this.phase = 'roundEnd';
        this.turn = (this.first + this.round) % this.players.length;
    }

    do_next() {
        if (this.phase !== 'roundEnd') return this.fail('今は進めません');
        this.setupRound();
        return true;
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
