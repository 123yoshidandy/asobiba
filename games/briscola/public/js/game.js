/**
 * ブリスコラのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現する（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字。ランクは A・2〜7・J（兵）・Q（馬）・K（王）、スートは D コイン・C カップ・S 剣・B 棍棒（40枚）
 *
 * ルール
 * - 2〜4人。4人は向かい合う2人が組（席 0・2 と席 1・3）。3人はコインの2を抜いた39枚で、個人戦
 * - 手札は3枚。山札の次の1枚を表にし、そのスートが切り札。その札は山札の一番下に置き、最後に引く
 * - トリックは、全員が1枚ずつ出す。同じスートを出す義務はない。切り札が出ていれば一番強い切り札、
 *   なければ最初に出た札のスートで一番強い札の勝ち。強さは A・3・王・馬・兵・7・6・5・4・2 の順
 * - 勝った人が札を取り、勝った人から順に山札を1枚ずつ引いて、次のトリックを始める
 * - 点は A=11・3=10・王=4・馬=3・兵=2 で、合計120点。2人・4人は61点以上の勝ち、60対60は引き分け。3人は一番多い人の勝ち
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 3;
export const WIN_POINTS = 61;
export const TOTAL_POINTS = 120;
export const COMMAND_FIELDS = { play: ['card'] };
const MAX_LOGS = 200;

export const SUITS = ['D', 'C', 'S', 'B'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', 'J', 'Q', 'K'];
export const SUIT_NAMES = { D: 'コイン', C: 'カップ', S: '剣', B: '棍棒' };
export const RANK_LABELS = { J: '兵', Q: '馬', K: '王' };
export const POINTS = { A: 11, 3: 10, K: 4, Q: 3, J: 2 };
const ORDER = ['2', '4', '5', '6', '7', 'J', 'Q', 'K', '3', 'A']; // 弱い順
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
const REMOVED_FOR_THREE = '2D';

export const suitOf = (card) => card[1];
export const rankOf = (card) => card[0];
export const rankLabel = (card) => RANK_LABELS[card[0]] ?? card[0];
export const pointsOf = (card) => POINTS[card[0]] ?? 0;
export const strengthOf = (card) => ORDER.indexOf(card[0]);
export const cardName = (card) => `${SUIT_NAMES[suitOf(card)]}の${rankLabel(card)}`;
export const deckFor = (count) => (count === 3 ? DECK.filter(c => c !== REMOVED_FOR_THREE) : DECK);
export const teamOf = (seat, count) => (count === 4 ? seat % 2 : seat);
export const sortCards = (cards, trump) => [...cards].sort((a, b) =>
    (suitOf(a) === trump) - (suitOf(b) === trump) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || strengthOf(a) - strengthOf(b));

// b が、場で今勝っている a より強いか
export const beats = (b, a, trump) => (suitOf(b) === suitOf(a) ? strengthOf(b) > strengthOf(a) : suitOf(b) === trump);

// トリックで勝っている出し札 { seat, card }
export const winningPlay = (trick, trump) => trick.reduce((best, p) => (best === null || beats(p.card, best.card, trump) ? p : best), null);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, cpuLevel: typeof options.cpuLevel === 'string' ? options.cpuLevel : 'normal' };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], points: 0, tricks: 0 }));
        const count = this.players.length;
        this.deck = shuffle([...deckFor(count)], createRandom(seed));
        const hands = this.players.map(() => this.deck.splice(0, HAND_SIZE));
        this.trumpCard = this.deck.shift();
        this.trump = suitOf(this.trumpCard);
        this.deck.push(this.trumpCard);
        this.players.forEach((p, i) => { p.hand = sortCards(hands[i], this.trump); });
        this.first = seed % count;
        this.turn = this.first;
        this.phase = 'play';
        this.trick = [];          // 今のトリックの出し札 [{ seat, card }]
        this.lastTrick = null;    // { no, plays, winner, points }
        this.trickNo = 0;         // 終わったトリックの数
        this.gone = [];           // 出し終わって、みんなが見た札
        this.winners = [];
        this.commands = [];
        this.logs = [`切り札は${SUIT_NAMES[this.trump]}`];
        this.logDropped = 0;
        this.lastError = null;
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    legalFor(seat) {
        return this.phase === 'play' && seat === this.turn ? this.players[seat].hand.map(card => ({ type: 'play', card })) : [];
    }

    // 組ごと（3人・2人は席ごと）の点
    teamPoints() {
        const count = this.players.length;
        const totals = Array(count === 4 ? 2 : count).fill(0);
        this.players.forEach(p => { totals[teamOf(p.id, count)] += p.points; });
        return totals;
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        const player = this.players[playerId];
        if (!player) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || command.type !== 'play') return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const { card } = command;
        if (typeof card !== 'string' || !player.hand.includes(card)) return this.fail('持っていない札です');
        player.hand.splice(player.hand.indexOf(card), 1);
        this.trick.push({ seat: playerId, card });
        this.commands.push({ playerId, command: { type: 'play', card } });
        this.log(`${player.name}は${cardName(card)}を出しました`);
        if (this.trick.length < this.players.length) this.turn = (playerId + 1) % this.players.length;
        else this.finishTrick();
        return true;
    }

    finishTrick() {
        const { seat: winner } = winningPlay(this.trick, this.trump);
        const points = this.trick.reduce((sum, p) => sum + pointsOf(p.card), 0);
        const count = this.players.length;
        this.players[winner].points += points;
        this.players[winner].tricks++;
        this.trickNo++;
        this.gone.push(...this.trick.map(p => p.card));
        this.lastTrick = { no: this.trickNo, plays: this.trick, winner, points };
        this.trick = [];
        this.log(`${this.players[winner].name}がトリックを取りました（${points}点）`);
        for (let i = 0; i < count && this.deck.length; i++) {
            const p = this.players[(winner + i) % count];
            p.hand = sortCards([...p.hand, this.deck.shift()], this.trump);
        }
        if (this.players.every(p => p.hand.length === 0)) return this.finish();
        this.turn = winner;
        return undefined;
    }

    finish() {
        this.phase = 'end';
        this.turn = null;
        const count = this.players.length;
        const totals = this.teamPoints();
        const top = Math.max(...totals);
        const drawn = count !== 3 && top < WIN_POINTS;
        this.winners = drawn ? [] : this.players.filter(p => totals[teamOf(p.id, count)] === top).map(p => p.id);
        this.log(drawn ? '60対60の引き分けです' : `${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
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
