/**
 * どうぶつ市のルール（DOM に触れない）
 *
 * 動物8種の札が4枚ずつ。手番の人は「せり」か「持ちかけ」をする
 *  - せり：山札の上の1枚を出し、ほかの人が順に値を上げるか降りる。出した人は、渡して代金を受け取るか、同じ額を払って自分のものにする
 *  - 持ちかけ：同じ動物を持つ相手に、お金の札を伏せて出す。相手は受け入れるか、自分も伏せて出して比べる
 *    多い方が、2人の持つその動物を全部集める（出したお金は、入れ替わる）
 * 全種類が4枚そろったら終わり。勝った方が全部集めるので、持ちかけのたびに持ち主が減り、必ず終わる
 */

import { createRandom, createSeed, shuffle } from './random.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 5;
export const ANIMALS = [
    { id: 'chick', name: 'ひよこ', points: 20 },
    { id: 'rabbit', name: 'うさぎ', points: 60 },
    { id: 'cat', name: 'ねこ', points: 110 },
    { id: 'sheep', name: 'ひつじ', points: 170 },
    { id: 'fox', name: 'きつね', points: 240 },
    { id: 'deer', name: 'しか', points: 320 },
    { id: 'bear', name: 'くま', points: 420 },
    { id: 'elephant', name: 'ぞう', points: 550 }
];
export const COPIES = 4;
export const DECK_SIZE = ANIMALS.length * COPIES;
export const START_MONEY = [0, 0, 10, 10, 10, 10, 50, 50, 50];
// 何枚目の札が出たときに、全員へ配るか
export const INCOMES = { 8: 100, 16: 200, 24: 500 };
export const STEP = 10;             // 値の刻み
export const SET_BONUS = 50;        // そろえた組の数の2乗に掛ける
const MAX_LOGS = 300;

export const COMMAND_FIELDS = {
    auction: [], bid: ['amount'], pass: [], sell: [], keep: [],
    trade: ['target', 'animal', 'money'], accept: [], counter: ['money']
};

export const total = (cards) => cards.reduce((sum, value) => sum + value, 0);
export const setsOf = (animals) => animals.map((n, kind) => (n === COPIES ? kind : null)).filter(k => k !== null);
export function scoreOf(animals) {
    const sets = setsOf(animals);
    return sets.reduce((sum, k) => sum + ANIMALS[k].points, 0) + sets.length * sets.length * SET_BONUS;
}

/**
 * price 以上になるお金の札の選び方のうち、合計がいちばん小さく（同じなら枚数が少ない）ものを返す。足りなければ null
 */
export function payment(cards, price) {
    if (price <= 0) return [];
    const all = total(cards);
    if (all < price) return null;
    const best = new Map([[0, []]]);
    for (const value of cards) {
        if (value === 0) continue;
        for (const [sum, used] of [...best]) {
            const next = sum + value;
            const found = best.get(next);
            if (!found || found.length > used.length + 1) best.set(next, [...used, value]);
        }
    }
    const sum = Math.min(...[...best.keys()].filter(s => s >= price));
    return best.get(sum);
}

// money が、持っている札から選んだものか
export function holds(cards, money) {
    if (!Array.isArray(money) || money.length > cards.length) return false;
    const left = [...cards];
    return money.every(value => {
        const i = left.indexOf(value);
        if (i < 0) return false;
        left.splice(i, 1);
        return true;
    });
}

const sorted = (cards) => cards.sort((a, b) => a - b);

export default class Game {
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('人数が正しくありません');
        this.options = { seed: options.seed ?? createSeed() };
        this.random = createRandom(this.options.seed);
        this.players = players.map((p, id) => ({
            id, name: p.name, isCPU: Boolean(p.isCPU), money: [...START_MONEY], animals: ANIMALS.map(() => 0)
        }));
        this.deck = shuffle(ANIMALS.flatMap((_, kind) => Array(COPIES).fill(kind)), this.random); // 末尾が一番上
        this.turn = Math.floor(this.random() * players.length);
        this.phase = 'turn';        // turn：せりか持ちかけ / bid / decide / answer / end
        this.lot = null;            // せり { animal, high, leader, active, bidder }
        this.trade = null;          // 持ちかけ { from, to, animal, offer }
        this.lastSale = null;
        this.lastTrade = null;
        this.seq = 0;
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

    // 今操作する人（いつも1人）
    actors() {
        if (this.phase === 'turn') return [this.turn];
        if (this.phase === 'bid') return [this.lot.bidder];
        if (this.phase === 'decide') return [this.turn];
        if (this.phase === 'answer') return [this.trade.to];
        return [];
    }

    // seat が持ちかけられる相手と動物
    tradeOptions(seat) {
        const me = this.players[seat];
        const list = [];
        me.animals.forEach((mine, animal) => {
            if (mine === 0 || mine === COPIES) return;
            this.players.forEach(p => {
                if (p.id !== seat && p.animals[animal] > 0) list.push({ target: p.id, animal });
            });
        });
        return list;
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[seat]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handlers = {
            turn: { auction: this.auction, trade: this.offer }, bid: { bid: this.bid, pass: this.pass },
            decide: { sell: this.sell, keep: this.keep }, answer: { accept: this.accept, counter: this.counter }
        }[this.phase];
        if (!Object.hasOwn(handlers, command.type)) return this.fail('今はその操作はできません');
        if (this.actors()[0] !== seat) return this.fail('あなたの番ではありません');
        if (!handlers[command.type].call(this, seat, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = structuredClone(command[key]); });
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    // ---- せり ----

    auction(seat) {
        if (this.deck.length === 0) return this.fail('山札がありません');
        const animal = this.deck.pop();
        const drawn = DECK_SIZE - this.deck.length;
        const income = INCOMES[drawn];
        if (income) {
            this.players.forEach(p => { p.money.push(income); sorted(p.money); });
            this.log(`${drawn}枚目が出たので、全員に${income}が配られました`);
        }
        const n = this.players.length;
        const active = Array.from({ length: n - 1 }, (_, i) => (seat + 1 + i) % n);
        this.lot = { animal, high: 0, leader: null, active, bidder: active[0] };
        this.phase = 'bid';
        this.log(`${this.players[seat].name}が${ANIMALS[animal].name}をせりに出しました`);
        return true;
    }

    bid(seat, { amount }) {
        const lot = this.lot;
        if (!Number.isInteger(amount) || amount % STEP !== 0 || amount <= lot.high) return this.fail(`${lot.high + STEP}以上を、${STEP}の刻みで出してください`);
        if (amount > total(this.players[seat].money)) return this.fail('持っているお金より多くは出せません');
        lot.high = amount;
        lot.leader = seat;
        this.log(`${this.players[seat].name}：${amount}`);
        this.nextBidder(seat, false);
        return true;
    }

    pass(seat) {
        this.log(`${this.players[seat].name}が降りました`);
        this.nextBidder(seat, true);
        return true;
    }

    nextBidder(seat, leave) {
        const lot = this.lot;
        const at = lot.active.indexOf(seat);
        if (leave) lot.active.splice(at, 1);
        const left = lot.active;
        if (left.length === 0) return this.settle(this.turn, 0, false);
        if (left.length === 1 && left[0] === lot.leader) {
            if (lot.high === 0) return this.settle(lot.leader, 0, false);
            this.phase = 'decide';
            return undefined;
        }
        lot.bidder = left[leave ? at % left.length : (at + 1) % left.length];
        return undefined;
    }

    sell() {
        return this.settle(this.lot.leader, this.lot.high, false);
    }

    keep(seat) {
        if (total(this.players[seat].money) < this.lot.high) return this.fail('お金が足りません');
        return this.settle(this.lot.leader, this.lot.high, true);
    }

    // せりの決着。kept：出した人が、同じ額を winner に払って自分のものにする
    settle(winner, price, kept) {
        const { animal } = this.lot;
        const seller = this.turn;
        const taker = kept || price === 0 ? seller : winner;
        if (price > 0) {
            const payer = this.players[kept ? seller : winner];
            const payee = this.players[kept ? winner : seller];
            for (const value of payment(payer.money, price)) {
                payer.money.splice(payer.money.indexOf(value), 1);
                payee.money.push(value);
            }
            sorted(payee.money);
        }
        this.players[taker].animals[animal]++;
        this.lastSale = { seq: ++this.seq, animal, seller, bidder: price > 0 ? winner : null, taker, price, kept };
        const name = ANIMALS[animal].name;
        if (price === 0) this.log(`値がつかず、${this.players[seller].name}が${name}を受け取りました`);
        else if (kept) this.log(`${this.players[seller].name}が${price}を払って、${name}を自分のものにしました`);
        else this.log(`${this.players[winner].name}が${price}で${name}を買いました`);
        this.noteSet(taker, animal);
        this.lot = null;
        this.endTurn();
        return true;
    }

    // ---- 持ちかけ ----

    offer(seat, { target, animal, money }) {
        if (!this.tradeOptions(seat).some(o => o.target === target && o.animal === animal)) return this.fail('その持ちかけはできません');
        const me = this.players[seat];
        if (!holds(me.money, money)) return this.fail('お金の札が正しくありません');
        this.trade = { from: seat, to: target, animal, offer: [...money] };
        this.phase = 'answer';
        this.log(`${me.name}が${this.players[target].name}に、${ANIMALS[animal].name}の持ちかけをしました（お金の札${money.length}枚）`);
        return true;
    }

    accept() {
        return this.resolve(null);
    }

    counter(seat, { money }) {
        if (!holds(this.players[seat].money, money)) return this.fail('お金の札が正しくありません');
        this.log(`${this.players[seat].name}も、お金の札${money.length}枚を伏せました`);
        return this.resolve([...money]);
    }

    resolve(counter) {
        const { from, to, animal, offer } = this.trade;
        const a = this.players[from];
        const b = this.players[to];
        const winner = counter && total(counter) > total(offer) ? to : from;
        const move = (src, dst, cards) => cards.forEach(value => {
            src.money.splice(src.money.indexOf(value), 1);
            dst.money.push(value);
        });
        move(a, b, offer);
        if (counter) move(b, a, counter);
        sorted(a.money);
        sorted(b.money);
        const loser = this.players[winner === from ? to : from];
        const count = loser.animals[animal];
        this.players[winner].animals[animal] += count;
        loser.animals[animal] = 0;
        this.lastTrade = { seq: ++this.seq, from, to, animal, winner, accepted: !counter, count, offer, counter };
        this.log(`${counter ? '比べて' : `${b.name}が受け入れて`}、${this.players[winner].name}が${ANIMALS[animal].name}を${count}枚もらいました`);
        this.noteSet(winner, animal);
        this.trade = null;
        this.endTurn();
        return true;
    }

    // ---- 進行 ----

    noteSet(seat, animal) {
        if (this.players[seat].animals[animal] === COPIES) this.log(`${this.players[seat].name}の${ANIMALS[animal].name}がそろいました`);
    }

    endTurn() {
        const n = this.players.length;
        this.phase = 'turn';
        for (let i = 1; i <= n; i++) {
            const seat = (this.turn + i) % n;
            if (this.deck.length > 0 || this.tradeOptions(seat).length > 0) {
                this.turn = seat;
                return;
            }
        }
        // 山札がなく、誰も持ちかけられないのは、全種類がそろったとき
        this.phase = 'end';
        const scores = this.players.map(p => scoreOf(p.animals));
        const top = Math.max(...scores);
        this.winners = this.players.filter(p => scores[p.id] === top).map(p => p.id);
        this.log(`${this.winners.map(s => this.players[s].name).join('と')}の勝ちです`);
    }

    // ---- 道具 ----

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
