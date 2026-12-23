/**
 * ブタのしっぽのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（札の並びはシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'QH'）。T は10。ジョーカーは使わない
 * 席は 0 から順に回る
 *
 * ルール（日本で広く遊ばれる形）
 * - 2〜4人。52枚（ジョーカーなし）を、よく切って、伏せたまま輪の形に並べる（輪には52の場所がある）
 * - 順に、自分の番に、輪の伏せた札を1枚めくって、場の真ん中に表向きで重ねる
 * - 場に出した札が、1つ前の札（場の一番上）と同じマークか同じ数字なら、場の札をすべて引き取る（出した札も含む）
 * - 引き取った札は、自分の前に表向きに置く。自分の番には、輪をめくる代わりに、その中の1枚を場に出してもよい
 * - 輪の札がなくなったら、終わり。手元の札がいちばん少ない人の勝ち（同じ枚数なら、みんな勝ち）
 *
 * 細かい所は、次のように決めた
 * - 最初にめくる人は、席0（人間）。オンラインは対局ごとにくじで決める（options.firstSeat）。席の順に回る
 * - 場に札がないときは、どの札を出してもそろわない（引き取りは起きない）
 * - 引き取りが起きたら、次の人は、空になった場に出す
 * - 場に残った札（終わったとき）は、数えない
 * - 引き取った札は全員が見ていた札なので、手元の札は全員に見える
 * - そろう札を自分から出すこと（手元から出して引き取る）もできる。ふつうは損なので、CPU はしない（やさしいはうっかりする）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const RING_SIZE = DECK.length;
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { flip: ['slot'], play: ['card'] };

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
// 同じマークか同じ数字か（場の一番上と出した札が「そろう」条件）
export const matches = (a, b) => !!a && !!b && (rankOf(a) === rankOf(b) || suitOf(a) === suitOf(b));

// 手元の札の並び（スート順、数字順）
const ORDER = Object.fromEntries(DECK.map((card, i) => [card, i]));
const byOrder = (a, b) => ORDER[a] - ORDER[b];

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: []
        }));
        this.phase = 'play';         // play：めくる・出す / end：終わり
        // 最初に動く席（options.firstSeat。既定は席0で、記録に入れない）。オンラインの部屋は対局ごとに引き直す
        this.firstSeat = Number.isInteger(options.firstSeat) && options.firstSeat > 0 && options.firstSeat < players.length ? options.firstSeat : 0;
        if (this.firstSeat) this.options.firstSeat = this.firstSeat;
        this.turn = this.firstSeat;
        this.ring = shuffle([...DECK], this.random);   // 輪の52の場所。めくった場所は null
        this.table = [];             // 場（下から順。最後が一番上）
        this.winners = [];
        this.takes = this.players.map(() => 0);   // 引き取った回数
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.log('輪に札を並べました。めくっていきます');
        this.emit({ type: 'deal' });
    }

    isOver() {
        return this.phase === 'end';
    }

    ringCount() {
        return this.ring.reduce((n, c) => n + (c === null ? 0 : 1), 0);
    }

    // めくれる場所
    slots() {
        return this.ring.flatMap((c, i) => (c === null ? [] : [i]));
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const handler = { flip: this.flip, play: this.play }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'flip', slot }：輪の slot 番の札をめくって、場に出す
    flip(seat, { slot }) {
        if (!Number.isInteger(slot) || slot < 0 || slot >= RING_SIZE || this.ring[slot] === null) return this.fail('その札はめくれません');
        const card = this.ring[slot];
        this.ring[slot] = null;
        this.put(seat, card, 'ring', slot);
        return true;
    }

    // { type: 'play', card }：手元の card を場に出す
    play(seat, { card }) {
        const hand = this.players[seat].hand;
        const at = hand.indexOf(card);
        if (typeof card !== 'string' || at < 0) return this.fail('その札は持っていません');
        hand.splice(at, 1);
        this.put(seat, card, 'hand', null);
        return true;
    }

    // ---- 進行 ----

    // 札を場に出し、そろったら場をすべて引き取る。そのあと、終わりか次の人へ
    put(seat, card, source, slot) {
        const me = this.players[seat];
        const top = this.table.at(-1) ?? null;
        this.table.push(card);
        const take = matches(card, top);
        const name = me.name;
        const text = cardText(card);
        let taken = [];
        if (take) {
            taken = [...this.table];
            me.hand = [...me.hand, ...taken].sort(byOrder);
            this.table = [];
            this.takes[seat]++;
            this.log(`${name}が${source === 'ring' ? 'めくった' : '出した'}${text}が${cardText(top)}とそろい、${taken.length}枚を引き取った`);
        } else {
            this.log(`${name}が${source === 'ring' ? '輪から' : '手元から'}${text}を出した`);
        }
        const over = this.ringCount() === 0;
        this.turn = over ? null : (seat + 1) % this.players.length;
        this.emit({ type: 'play', seat, card, source, slot, take, taken });
        if (over) this.endGame();
    }

    endGame() {
        this.phase = 'end';
        this.turn = null;
        const least = Math.min(...this.players.map(p => p.hand.length));
        this.winners = this.players.filter(p => p.hand.length === least).map(p => p.id);
        this.log(`終わり。${this.winners.map(id => this.players[id].name).join('・')}の勝ち（${least}枚）`);
        this.emit({ type: 'end', winners: [...this.winners] });
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    // 輪は、札が残っているかどうかだけ（中身は、めくるまで見せない）
    publicState() {
        return {
            phase: this.phase,
            turn: this.turn,
            ring: this.ring.map(c => c !== null),
            ringCount: this.ringCount(),
            table: [...this.table],
            winners: [...this.winners],
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, hand: [...p.hand], takes: this.takes[p.id]
            }))
        };
    }

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState() });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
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

    // 保存する形（参加者・設定・操作の記録）。オンライン対戦のサーバーもこの形で保存する
    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    // 操作の記録から同じゲームを作り直す
    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}

// ログに出す札（10 は T と書かない）
export function rankText(card) {
    return rankOf(card) === 'T' ? '10' : rankOf(card);
}

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };
export function cardText(card) {
    return `${SUIT_MARKS[suitOf(card)]}${rankText(card)}`;
}
