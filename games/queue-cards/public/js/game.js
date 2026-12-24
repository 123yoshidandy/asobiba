/**
 * ぎょうれつ札のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（札の並びはシードから決まる）
 *
 * 札の番号は 色×11＋数（6色、0〜10、66枚）
 * phase：play（1枚出す）→ keep（残った4枚から2枚を選ぶ）→ end
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const COLORS = 6;
export const VALUES = 11;
export const HAND = 5;
export const FIRST_LINE = 6;
export const OPTIONS = [];
export const COLOR_NAMES = ['赤', '青', '緑', '黄', '紫', '橙'];
export const COLOR_MARKS = ['●', '▲', '■', '◆', '★', '✚'];
export const DECK = Array.from({ length: COLORS * VALUES }, (_, i) => i);
export const colorOf = (card) => Math.floor(card / VALUES);
export const valueOf = (card) => card % VALUES;
export const cardName = (card) => `${COLOR_NAMES[colorOf(card)]}${valueOf(card)}`;

export const COMMAND_FIELDS = { play: ['card'], keep: ['cards'] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

// card を列の最後に出したときに引き取る札。すぐ前の「数」枚は安全で、それより前の同じ色か、数が以下の札
export function takenBy(line, card) {
    const value = valueOf(card);
    const open = line.slice(0, Math.max(0, line.length - value));
    return open.filter(c => colorOf(c) === colorOf(card) || valueOf(c) <= value);
}

// 色ごとに、多数の席（1枚1点にできる人）。2人のときは、2枚以上多い人だけ
export function majorities(piles) {
    return Array.from({ length: COLORS }, (_, color) => {
        const counts = piles.map(pile => pile.filter(c => colorOf(c) === color).length);
        const max = Math.max(...counts);
        if (max === 0) return [];
        if (piles.length === 2) return counts.flatMap((n, i) => (n >= counts[1 - i] + 2 ? [i] : []));
        return counts.flatMap((n, i) => (n === max ? [i] : []));
    });
}

export function scoresOf(piles) {
    const major = majorities(piles);
    return piles.map((pile, seat) => pile.reduce((sum, c) => sum + (major[colorOf(c)].includes(seat) ? 1 : valueOf(c)), 0));
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], taken: [], kept: null }));
        this.deck = shuffle([...DECK], this.random);
        this.players.forEach(p => { p.hand = this.deck.splice(-HAND).sort((a, b) => a - b); });
        this.line = this.deck.splice(-FIRST_LINE);
        this.turn = Math.floor(this.random() * this.players.length);
        this.phase = 'play';
        this.finalLeft = null;      // 山札を引かずに出す、残りの番の数
        this.last = null;           // 直前の番：{ seq, seat, card, taken }
        this.seq = 0;
        this.winners = [];
        this.scores = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.log(`${this.players[this.turn].name}から始めます`);
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key] ?? null; });
        if (!this[`do_${command.type}`](seat, recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    do_play(seat, { card }) {
        if (this.phase !== 'play') return this.fail('今は出せません');
        const p = this.players[seat];
        if (!p.hand.includes(card)) return this.fail('手札にない札です');
        const taken = takenBy(this.line, card);
        p.hand = p.hand.filter(c => c !== card);
        this.line = [...this.line.filter(c => !taken.includes(c)), card];
        p.taken.push(...taken);
        this.last = { seq: ++this.seq, seat, card, taken };
        this.log(`${p.name}：${cardName(card)} を出して、${taken.length ? `${taken.map(cardName).join('・')} を引き取る` : '何も引き取らない'}`);
        const count = this.players.length;
        if (this.finalLeft !== null) this.finalLeft--;
        else {
            if (this.deck.length) p.hand = [...p.hand, this.deck.pop()].sort((a, b) => a - b);
            const allColors = new Set(p.taken.map(colorOf)).size === COLORS;
            if (allColors || this.deck.length === 0) {
                this.finalLeft = count;
                this.log(`${allColors ? `${p.name}が6色そろえました` : '山札がなくなりました'}。全員があと1回ずつ、引かずに出します`);
            }
        }
        this.turn = (seat + 1) % count;
        if (this.finalLeft === 0) {
            this.phase = 'keep';
            this.log('手札から2枚を選んで、自分の札に加えます');
        }
        return true;
    }

    do_keep(seat, { cards }) {
        if (this.phase !== 'keep') return this.fail('今は選べません');
        const p = this.players[seat];
        if (!Array.isArray(cards) || cards.length !== 2 || cards[0] === cards[1] || !cards.every(c => p.hand.includes(c))) return this.fail('手札から2枚を選んでください');
        p.kept = [...cards];
        this.log(`${p.name}：2枚を選んだ`);
        this.turn = (seat + 1) % this.players.length;
        if (this.players.every(q => q.kept)) this.finish();
        return true;
    }

    finish() {
        this.players.forEach(p => {
            p.taken.push(...p.kept);
            p.hand = [];
            this.log(`${p.name}が加えた札：${p.kept.map(cardName).join('・')}`);
        });
        this.scores = scoresOf(this.players.map(p => p.taken));
        // 同じ点なら、札の少ない人
        const rank = (p) => this.scores[p.id] * 1000 + p.taken.length;
        const best = Math.min(...this.players.map(rank));
        this.winners = this.players.filter(p => rank(p) === best).map(p => p.id);
        this.phase = 'end';
        this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}が ${this.scores[this.winners[0]]} 点で${this.winners.length > 1 ? '引き分け' : '勝ち'}`);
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
