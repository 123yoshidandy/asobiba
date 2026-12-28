/**
 * アーボレータムのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（札の並びはシードから決まる）
 *
 * phase：draw（2回）→ place → discard → 次の人の draw … / end（山札がなくなった番の終わり）
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { NUMBERS, SPECIES, speciesCount, speciesOf, cardName, openSlots, bestPaths, scoringRights } from './rules.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND = 7;
export const OPTIONS = [];

export const COMMAND_FIELDS = { draw: ['from'], place: ['card', 'x', 'y'], discard: ['card'] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.species = speciesCount(players.length);
        this.deck = shuffle(Array.from({ length: this.species * NUMBERS }, (_, i) => i), this.random);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: this.deck.splice(0, HAND).sort((a, b) => a - b), garden: [], discards: [] }));
        this.turn = Math.floor(this.random() * this.players.length);
        this.phase = 'draw';
        this.drawn = 0;
        this.last = null;          // 直前の手：{ seq, seat, type }
        this.seq = 0;
        this.result = null;
        this.winners = [];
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

    // 引ける場所：-1 は山札、ほかはその席の捨て札
    sources() {
        const list = this.players.filter(p => p.discards.length).map(p => p.id);
        return this.deck.length ? [-1, ...list] : list;
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(k => { recorded[k] = command[k] ?? null; });
        if (!this[`do_${command.type}`](seat, recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    do_draw(seat, { from }) {
        if (this.phase !== 'draw') return this.fail('今は引けません');
        if (!this.sources().includes(from)) return this.fail('そこからは引けません');
        const p = this.players[seat];
        const card = from === -1 ? this.deck.pop() : this.players[from].discards.pop();
        p.hand.push(card);
        p.hand.sort((a, b) => a - b);
        this.drawn++;
        this.mark(seat, 'draw');
        // 山札から引いた札の中身は、記録にも出さない
        this.log(from === -1 ? `${p.name}：山札から引いた` : `${p.name}：${this.players[from].name}の捨て札の${cardName(card)}を引いた`);
        if (this.drawn >= 2 || !this.sources().length) this.phase = 'place';
        return true;
    }

    do_place(seat, { card, x, y }) {
        if (this.phase !== 'place') return this.fail('今は置けません');
        const p = this.players[seat];
        if (!p.hand.includes(card)) return this.fail('その札は持っていません');
        if (!openSlots(p.garden).some(s => s.x === x && s.y === y)) return this.fail('そこには置けません');
        p.hand.splice(p.hand.indexOf(card), 1);
        p.garden.push({ card, x, y });
        this.phase = 'discard';
        this.mark(seat, 'place');
        this.log(`${p.name}：${cardName(card)}を植えた`);
        return true;
    }

    do_discard(seat, { card }) {
        if (this.phase !== 'discard') return this.fail('今は捨てられません');
        const p = this.players[seat];
        if (!p.hand.includes(card)) return this.fail('その札は持っていません');
        p.hand.splice(p.hand.indexOf(card), 1);
        p.discards.push(card);
        this.mark(seat, 'discard');
        this.log(`${p.name}：${cardName(card)}を捨てた`);
        if (!this.deck.length) this.finish();
        else {
            this.turn = (this.turn + 1) % this.players.length;
            this.phase = 'draw';
            this.drawn = 0;
        }
        return true;
    }

    mark(seat, type) {
        this.last = { seq: ++this.seq, seat, type };
    }

    finish() {
        const rights = scoringRights(this.players.map(p => p.hand), this.species);
        this.result = this.players.map((p, i) => {
            const paths = bestPaths(p.garden, this.species);
            const scored = paths.map((path, s) => ({ species: s, points: path.points, cards: path.cards })).filter(e => e.points > 0 && rights[i][e.species]);
            return {
                score: scored.reduce((sum, e) => sum + e.points, 0),
                variety: new Set(p.garden.map(c => speciesOf(c.card))).size,
                scored,
                hand: [...p.hand]
            };
        });
        const rank = (r) => r.score * 100 + r.variety;
        const best = Math.max(...this.result.map(rank));
        this.winners = this.players.filter((_, i) => rank(this.result[i]) === best).map(p => p.id);
        this.phase = 'end';
        this.players.forEach((p, i) => this.log(`${p.name}：${this.result[i].score}点（${this.result[i].scored.map(e => `${SPECIES[e.species]}${e.points}`).join('・') || 'なし'}）`));
        this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}の${this.winners.length > 1 ? '引き分け' : '勝ち'}`);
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
