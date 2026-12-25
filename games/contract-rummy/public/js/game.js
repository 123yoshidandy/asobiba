/**
 * コントラクトラミー（2〜4人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じ対局を再現できる（配り方・山札の並びはシードから決まる）
 *
 * 流れ：引く（phase 'draw'）→ 山札から引いたときは、ほかの人が順に捨て札を買える（'buy'）→ 出す・足す・捨てる（'play'）
 */

import { createSeed, createRandom, shuffle } from './random.js';
import {
    CONTRACTS, makeDeck, handSize, handPoints, isJoker, cardText, setShape, meldText, contiguous,
    layoffInto, swapPlan, runShapes
} from './rules.js';

export * from './rules.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const ROUND_CHOICES = [7, 4];
export const DEFAULT_ROUNDS = 7;
export const MAX_BUYS = 3;
const MAX_RESHUFFLES = 2;
const TURNS_PER_PLAYER = 40;   // 1回の番の上限（終わらない回をなくす）
const MAX_LOGS = 400;
const MAX_EVENTS = 150;

// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = {
    draw: ['from'], buy: [], pass: [], meld: ['melds'], layoff: ['card', 'meld', 'end'], swap: ['card', 'meld'], discard: ['card']
};

export const normalizeRounds = (value) => (ROUND_CHOICES.includes(Number(value)) ? Number(value) : DEFAULT_ROUNDS);
export const normalizeCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || MIN_PLAYERS));

export default class Game {
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('人数が正しくありません');
        this.options = { ...options, seed: options.seed ?? createSeed(), rounds: normalizeRounds(options.rounds), buy: options.buy !== false };
        this.players = players.map((p, id) => ({ id, name: p.name, isCPU: !!p.isCPU, hand: [], score: 0, down: false, downTurn: 0, buys: 0, known: [] }));
        this.commands = [];
        this.events = [];
        this.eventSeq = 0;
        this.logs = [];
        this.logDropped = 0;
        this.winners = [];
        this.lastError = null;
        this.round = 1;
        this.startRound();
    }

    static replay(players, options, commands) {
        const game = new Game(players, options);
        for (const { seat, ...command } of commands) {
            if (!game.applyCommand(seat, command)) throw new Error(`記録を再現できません：${game.lastError}`);
        }
        return game;
    }

    persist() {
        return { players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })), options: { ...this.options }, commands: structuredClone(this.commands) };
    }

    isOver() {
        return this.phase === 'end';
    }

    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    get contract() {
        return CONTRACTS[this.round - 1];
    }

    startRound() {
        const rng = createRandom((this.options.seed + this.round * 7919) >>> 0);
        const deck = shuffle(makeDeck(this.players.length), rng);
        const size = handSize(this.round);
        for (const p of this.players) {
            p.hand = deck.splice(0, size);
            p.down = false;
            p.downTurn = 0;
            p.buys = 0;
            p.known = [];
        }
        this.discard = [deck.pop()];
        this.stock = deck;
        this.table = [];
        this.nextMeld = 1;
        this.turn = (this.round - 1) % this.players.length;
        this.turnNo = 1;
        this.reshuffles = 0;
        this.lastDiscarder = null;
        this.buyQueue = [];
        this.phase = 'draw';
        this.log(`第${this.round}回`);
        this.emit('deal', { round: this.round, hands: this.players.map(p => [...p.hand]) });
    }

    // いま操作する席
    actor() {
        if (this.phase === 'end') return null;
        return this.phase === 'buy' ? this.buyQueue[0] : this.turn;
    }

    canAdd(seat) {
        const p = this.players[seat];
        return p.down && this.turnNo > p.downTurn;
    }

    reject(message) {
        this.lastError = message;
        return false;
    }

    applyCommand(seat, command) {
        const type = command?.type;
        if (!Object.hasOwn(COMMAND_FIELDS, type)) return this.reject('その操作はできません');
        if (this.phase === 'end') return this.reject('ゲームは終わっています');
        if (seat !== this.actor()) return this.reject('あなたの番ではありません');
        const clean = { type };
        for (const field of COMMAND_FIELDS[type]) if (command[field] !== undefined) clean[field] = structuredClone(command[field]);
        // 記録は先に積む（回が終わって配り直すまでを、1つの操作にする）
        this.commands.push({ seat, ...clean });
        if (this[`do_${type}`](seat, clean)) {
            this.lastError = null;
            return true;
        }
        this.commands.pop();
        return false;
    }

    do_draw(seat, { from }) {
        if (this.phase !== 'draw') return this.reject('もう引いています');
        const player = this.players[seat];
        if (from === 'discard') {
            if (this.discard.length === 0) return this.reject('捨て札がありません');
            const card = this.discard.pop();
            player.hand.push(card);
            player.known.push(card);
            this.phase = 'play';
            this.log(`${player.name}が捨て札の${cardText(card)}を取りました`);
            this.emit('draw', { seat, from, card });
            return true;
        }
        if (from !== 'stock' || this.stock.length === 0) return this.reject('山札から引けません');
        const card = this.stock.pop();
        player.hand.push(card);
        this.buyQueue = this.buyers(seat);
        this.phase = this.buyQueue.length > 0 ? 'buy' : 'play';
        this.emit('draw', { seat, from, card });
        return true;
    }

    // 捨て札を買える人（番の人の次から順に）
    buyers(seat) {
        if (!this.options.buy || this.discard.length === 0 || this.stock.length === 0) return [];
        const n = this.players.length;
        return Array.from({ length: n - 1 }, (_, i) => (seat + 1 + i) % n)
            .filter(s => s !== this.lastDiscarder && !this.players[s].down && this.players[s].buys < MAX_BUYS);
    }

    do_buy(seat) {
        if (this.phase !== 'buy') return this.reject('今は買えません');
        const player = this.players[seat];
        const card = this.discard.pop();
        player.hand.push(card);
        player.known.push(card);
        player.hand.push(this.stock.pop());
        player.buys++;
        this.buyQueue = [];
        this.phase = 'play';
        this.log(`${player.name}が${cardText(card)}を買いました（山札からも1枚）`);
        this.emit('buy', { seat, card });
        return true;
    }

    do_pass() {
        if (this.phase !== 'buy') return this.reject('今はその操作はできません');
        this.buyQueue.shift();
        if (this.buyQueue.length === 0) this.phase = 'play';
        return true;
    }

    // 出す組を確かめる。よければ組の形の配列
    checkContract(seat, melds) {
        const player = this.players[seat];
        if (!Array.isArray(melds) || melds.some(m => !Array.isArray(m) || m.some(c => typeof c !== 'string'))) return null;
        const cards = melds.flat();
        if (new Set(cards).size !== cards.length || cards.some(c => !player.hand.includes(c))) return null;
        const [sets, runs] = this.contract;
        if (melds.length !== sets + runs) return null;
        const last = this.round === 7;
        if (last && cards.length !== player.hand.length) return null;
        // 組ごとに、3枚組か続きかを決める
        let setLeft = sets;
        let runLeft = runs;
        const choices = [];
        for (const group of melds) {
            const set = setLeft > 0 && group.length === 3 ? setShape(group) : null;
            if (set) {
                setLeft--;
                choices.push([set]);
                continue;
            }
            const list = runLeft > 0 && (last ? group.length >= 4 : group.length === 4) ? runShapes(group) : [];
            if (list.length === 0) return null;
            runLeft--;
            choices.push(list);
        }
        // 同じ人の同じマークの続きが、すき間なく隣り合わない置き方を選ぶ
        const pick = (i, shapes) => {
            if (i === choices.length) return shapes;
            for (const shape of choices[i]) {
                const found = shapes.some(m => contiguous(m, shape)) ? null : pick(i + 1, [...shapes, shape]);
                if (found) return found;
            }
            return null;
        };
        return pick(0, []);
    }

    do_meld(seat, { melds }) {
        if (this.phase !== 'play') return this.reject('先に札を引きます');
        const player = this.players[seat];
        if (player.down) return this.reject('この回の課題は、もう出しています');
        const shapes = this.checkContract(seat, melds);
        if (!shapes) return this.reject('課題のとおりの組になっていません');
        const placed = shapes.map(shape => ({ id: `m${this.nextMeld++}`, owner: seat, ...shape }));
        this.table.push(...placed);
        this.remove(player, placed.flatMap(m => m.cards));
        player.down = true;
        player.downTurn = this.turnNo;
        this.log(`${player.name}が課題を出しました（${placed.map(meldText).join('・')}）`);
        this.emit('meld', { seat, melds: placed });
        if (player.hand.length === 0) this.finishRound(seat);
        return true;
    }

    do_layoff(seat, { card, meld: id, end }) {
        if (this.phase !== 'play') return this.reject('先に札を引きます');
        if (!this.canAdd(seat)) return this.reject('足せるのは、課題を出した次の番からです');
        const player = this.players[seat];
        const index = this.table.findIndex(m => m.id === id);
        if (index < 0 || !player.hand.includes(card)) return this.reject('その札は足せません');
        const next = layoffInto(this.table[index], card, end);
        if (!next) return this.reject('その札は、その組には足せません');
        this.table[index] = next;
        this.remove(player, [card]);
        this.log(`${player.name}が${cardText(card)}を${meldText(next)}に足しました`);
        this.emit('layoff', { seat, card, meldId: id });
        if (player.hand.length === 0) this.finishRound(seat);
        return true;
    }

    do_swap(seat, { card, meld: id }) {
        if (this.phase !== 'play') return this.reject('先に札を引きます');
        if (!this.canAdd(seat)) return this.reject('取り替えられるのは、課題を出した次の番からです');
        const player = this.players[seat];
        const plan = player.hand.includes(card) ? swapPlan(this.table, id, card) : null;
        if (!plan) return this.reject('その札とは取り替えられません');
        this.table = this.table.map(m => (m.id === id ? plan.replaced : m));
        this.table = this.table.map(m => (m.id === plan.to.id ? plan.to : m));
        this.remove(player, [card]);
        this.log(`${player.name}が${cardText(card)}でジョーカーを取り替えました`);
        this.emit('swap', { seat, card, joker: plan.joker, meldId: id, toId: plan.to.id });
        if (player.hand.length === 0) this.finishRound(seat);
        return true;
    }

    do_discard(seat, { card }) {
        if (this.phase !== 'play') return this.reject('先に札を引きます');
        const player = this.players[seat];
        if (!player.hand.includes(card)) return this.reject('その札はありません');
        this.remove(player, [card]);
        this.discard.push(card);
        this.lastDiscarder = seat;
        this.log(`${player.name}が${cardText(card)}を捨てました`);
        this.emit('discard', { seat, card });
        if (player.hand.length === 0) this.finishRound(seat);
        else this.nextTurn();
        return true;
    }

    remove(player, cards) {
        player.hand = player.hand.filter(c => !cards.includes(c));
        player.known = player.known.filter(c => !cards.includes(c));
    }

    nextTurn() {
        this.turnNo++;
        if (this.turnNo > TURNS_PER_PLAYER * this.players.length) return this.finishRound(null);
        this.turn = (this.turn + 1) % this.players.length;
        this.phase = 'draw';
        if (this.stock.length === 0) {
            if (this.reshuffles >= MAX_RESHUFFLES || this.discard.length <= 1) return this.finishRound(null);
            this.reshuffles++;
            const top = this.discard.pop();
            const rng = createRandom((this.options.seed + this.round * 7919 + this.reshuffles * 104729) >>> 0);
            this.stock = shuffle(this.discard, rng);
            this.discard = [top];
            this.log('捨て札を切り直して、山札にしました');
        }
        this.emit('turn', {});
    }

    // 回の終わり：手札の点が失点になる
    finishRound(out) {
        const left = this.players.map(p => handPoints(p.hand));
        this.players.forEach((p, i) => { p.score += left[i]; });
        const reveal = this.players.map(p => [...p.hand]);
        this.log(out === null ? '上がる人がなく、回が終わりました' : `${this.players[out].name}の上がり`);
        this.log(this.players.map((p, i) => `${p.name} +${left[i]}`).join('、'));
        this.emit('roundEnd', { out, left, scores: this.players.map(p => p.score), reveal });
        if (this.round >= this.options.rounds) {
            this.phase = 'end';
            const low = Math.min(...this.players.map(p => p.score));
            this.winners = this.players.filter(p => p.score === low).map(p => p.id);
            this.log(`${this.winners.map(i => this.players[i].name).join('と')}の勝ち`);
            this.emit('end', { scores: this.players.map(p => p.score), winners: [...this.winners] });
            return;
        }
        this.round++;
        this.startRound();
    }

    // 全員に見せてよい状態
    publicState() {
        return structuredClone({
            phase: this.phase,
            turn: this.phase === 'end' ? null : this.turn,
            buyer: this.phase === 'buy' ? this.buyQueue[0] : null,
            round: this.round,
            rounds: this.options.rounds,
            buy: this.options.buy,
            discardTop: this.discard.at(-1) ?? null,
            discardCount: this.discard.length,
            stockCount: this.stock.length,
            table: this.table,
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, score: p.score, down: p.down,
                canAdd: this.canAdd(p.id), buysLeft: MAX_BUYS - p.buys, known: p.known
            }))
        });
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) {
            this.logs.shift();
            this.logDropped++;
        }
    }

    emit(type, data) {
        this.events.push({ seq: ++this.eventSeq, type, ...structuredClone(data), state: this.publicState() });
        if (this.events.length > MAX_EVENTS) this.events.shift();
    }
}
