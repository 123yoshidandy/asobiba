/**
 * オーヘル（Oh Hell）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'2C'・'TD'・'QS'・'AH'）。T は10。スートは C♣・D♦・S♠・H♥
 * 席は時計回りに 0→1→2→…
 *
 * 採ったルール（ブラインド・ビッドのトリックテイキング。ジョーカーなしの52枚）
 * - 3〜5人（個人戦）。ラウンドごとに手札の枚数が変わる。1枚から1枚ずつ増やして、最大枚数まで上がり、また1枚まで減らす
 *   最大枚数は、人数で決まる（51 ÷ 人数 の切り捨て。ただし13枚まで）：3人 13・4人 12・5人 10
 * - 配ったあと、山の一番上の1枚をめくる。そのスートが、このラウンドの切り札
 * - ビッド：親（ディーラー）の左隣から時計回りに、取るつもりのトリック数（0〜手札の枚数）を1人ずつ宣言する。親は最後に宣言する
 *   親は、全員の宣言の合計が手札の枚数と同じになる数は宣言できない（全員が当たらないようにするルール）
 * - 親の左隣が最初のトリックを始める。時計回りに1枚ずつ出す。出されたスートを持っていれば、それを出す。なければ何を出してもよい
 *   始めるときは、どの札でもよい（切り札でもよい）
 * - トリックを取るのは、切り札が出ていれば一番高い切り札、なければ最初のスートの一番高い札（A が最強）。取った人が次を始める
 * - 点数（ラウンドごと）：宣言した数ぴったりのトリックを取れたら 10点＋取ったトリックの数。外れたら 0点（宣言が 0 で 0 トリックなら 10点）
 * - 全ラウンドの合計点が一番高い人の勝ち（同じなら、その全員が勝ち）。次のラウンドの親は、席の順に回る
 *
 * ラウンドの数の設定
 * - 通常：1 → 最大 → 1 を、1枚ずつ（3人 25回・4人 23回・5人 19回）
 * - 短縮：2枚ずつ（1・3・5…と最大まで上がり、同じ並びで1まで戻る。3人 13回・4人 13回・5人 11回）
 *
 * 公式のルールが幅広いので、次のように決めた
 * - 点数は「10点＋トリックの数」の型（ほかに、外れたぶんを引く型などがある）
 * - 最後に宣言する親の制限は、手札が1枚のラウンドにもかかる（その親は、0 か 1 のうち、合計が1にならないほうを宣言する）
 * - 切り札のスートは、めくった札で決める。めくった札は、山に残ったままで、誰の手にも入らない
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 5;
export const MAX_HAND = 13;
export const EXACT_BONUS = 10;
export const ROUND_MODES = ['full', 'short'];
export const DEFAULT_ROUNDS = 'full';
export const SUITS = ['C', 'D', 'S', 'H'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const MAX_LOGS = 200;
const MAX_EVENTS = 150;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { bid: ['bid'], play: ['card'] };

export const suitOf = (card) => card[1];
export const rankOf = (card) => RANKS.indexOf(card[0]) + 2; // 2〜14
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const normalizeRounds = (value) => (ROUND_MODES.includes(value) ? value : DEFAULT_ROUNDS);

// 人数ごとの、手札の最大の枚数（めくる1枚が残るようにする）
export const maxHand = (players) => Math.min(MAX_HAND, Math.floor((DECK.length - 1) / players));

// ラウンドごとの手札の枚数
export function roundSizes(players, mode = DEFAULT_ROUNDS) {
    const max = maxHand(players);
    const up = [];
    for (let k = 1; k < max; k += mode === 'short' ? 2 : 1) up.push(k);
    up.push(max);
    return [...up, ...up.slice(0, -1).reverse()];
}

// 手札の並び（クラブ・ダイヤ・スペード・ハートの順に、小さい順）
export const sortCards = (cards) => [...cards].sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankOf(a) - rankOf(b));

// 場の札 a が b に勝つか（led：最初のスート、trump：切り札のスート）
export function beats(a, b, led, trump) {
    const sa = suitOf(a);
    const sb = suitOf(b);
    if (sa === sb) return rankOf(a) > rankOf(b);
    if (sa === trump) return true;
    if (sb === trump) return false;
    return sa === led && sb !== led;
}

// トリックを取る人
export function trickWinner(trick, trump) {
    const led = suitOf(trick[0].card);
    return trick.reduce((best, t) => (beats(t.card, best.card, led, trump) ? t : best)).seat;
}

// 出せる札。hand：手札、trick：場の札
export function legalCards(hand, trick) {
    if (trick.length === 0) return [...hand];
    const led = suitOf(trick[0].card);
    const follow = hand.filter(c => suitOf(c) === led);
    return follow.length > 0 ? follow : [...hand];
}

// 1ラウンドの点（宣言ぴったりなら 10点＋トリック数、外れたら 0点）
export const roundPoints = (bid, tricks) => (bid === tricks ? EXACT_BONUS + tricks : 0);

export const normalizeOptions = (options = {}) => ({
    seed: (options.seed ?? createSeed()) >>> 0,
    rounds: normalizeRounds(options.rounds)
});

const cardText = (card) => `${{ C: '♣', D: '♦', S: '♠', H: '♥' }[card[1]]}${card[0] === 'T' ? '10' : card[0]}`;

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rounds }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        this.options = normalizeOptions(options);
        this.random = createRandom(this.options.seed);
        this.sizes = roundSizes(players.length, this.options.rounds);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], bid: null, tricks: 0, score: 0, exact: 0
        }));
        this.round = 0;
        this.handSize = 0;
        this.phase = 'bid';          // bid：宣言 / play：出す / end：終わり
        this.trumpCard = null;       // めくった札
        this.trump = null;           // 切り札のスート
        this.trick = [];             // 場のトリック [{ seat, card }]
        this.trickNo = 0;            // このラウンドで何回目のトリックか
        this.plays = [];             // このラウンドで出された札 [{ seat, card }]（出した順）
        this.turn = null;
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.deal();
    }

    get count() {
        return this.players.length;
    }

    get rounds() {
        return this.sizes.length;
    }

    isOver() {
        return this.phase === 'end';
    }

    // このラウンドの親（最後に宣言する席）。宣言も最初のトリックも、親の左隣から
    dealer() {
        return (this.round - 1) % this.count;
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'end' || this.turn === null ? [] : [this.turn];
    }

    // 親が宣言できない数（宣言の合計が手札の枚数になってしまう数）。親の番でなければ null
    forbiddenBid() {
        if (this.phase !== 'bid' || this.turn !== this.dealer()) return null;
        const others = this.players.reduce((sum, p) => sum + (p.bid ?? 0), 0);
        const forbidden = this.handSize - others;
        return forbidden >= 0 && forbidden <= this.handSize ? forbidden : null;
    }

    // 宣言できる数
    legalBids(seat) {
        if (this.phase !== 'bid' || seat !== this.turn) return [];
        const forbidden = this.forbiddenBid();
        return Array.from({ length: this.handSize + 1 }, (_, i) => i).filter(n => n !== forbidden);
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalCards(this.players[seat].hand, this.trick);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handler = { bid: { bid: this.bid }, play: { play: this.play } }[this.phase]?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'bid', bid }：手番の人が、取るつもりのトリック数を宣言する
    bid(seat, { bid }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!Number.isInteger(bid) || bid < 0 || bid > this.handSize) return this.fail(`宣言は0〜${this.handSize}です`);
        if (bid === this.forbiddenBid()) return this.fail(`親は、合計が${this.handSize}になる${bid}は宣言できません`);
        this.players[seat].bid = bid;
        this.emit({ type: 'bid', seat, bid });
        this.log(`${this.players[seat].name}は${bid}`);
        const next = (seat + 1) % this.count;
        if (this.players[next].bid !== null) this.startPlay();
        else this.turn = next;
        return true;
    }

    // { type: 'play', card }：手番の人が1枚出す
    play(seat, { card }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!this.players[seat].hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).includes(card)) return this.fail('出されたスートを出してください');
        const player = this.players[seat];
        player.hand.splice(player.hand.indexOf(card), 1);
        this.trick.push({ seat, card });
        this.plays.push({ seat, card });
        this.emit({ type: 'play', seat, card });
        if (this.trick.length < this.count) {
            this.turn = (seat + 1) % this.count;
            return true;
        }
        this.finishTrick();
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        this.handSize = this.sizes[this.round - 1];
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => {
            p.hand = sortCards(deck.splice(0, this.handSize));
            p.bid = null;
            p.tricks = 0;
        });
        this.trumpCard = deck[0];
        this.trump = suitOf(this.trumpCard);
        this.trick = [];
        this.trickNo = 0;
        this.plays = [];
        this.phase = 'bid';
        this.turn = (this.dealer() + 1) % this.count;
        this.emit({ type: 'deal', round: this.round, dealer: this.dealer() });
        this.log(`第${this.round}ラウンド（${this.handSize}枚）`);
    }

    startPlay() {
        this.phase = 'play';
        this.trickNo = 1;
        this.turn = (this.dealer() + 1) % this.count;
        this.emit({ type: 'lead', seat: this.turn });
    }

    finishTrick() {
        const winner = trickWinner(this.trick, this.trump);
        this.players[winner].tricks++;
        const cards = this.trick.map(t => `${this.players[t.seat].name} ${cardText(t.card)}`).join('、');
        this.log(`${this.trickNo}回目：${cards} → ${this.players[winner].name}が取る`);
        this.emit({ type: 'trick', winner, cards: this.trick.map(t => ({ ...t })), trickNo: this.trickNo });
        this.trick = [];
        if (this.players[winner].hand.length > 0) {
            this.trickNo++;
            this.turn = winner;
            return;
        }
        this.finishRound();
    }

    // ラウンドの終わり：宣言ぴったりの人に点を足す
    finishRound() {
        const bids = this.players.map(p => p.bid);
        const tricks = this.players.map(p => p.tricks);
        const added = this.players.map((p, i) => roundPoints(bids[i], tricks[i]));
        this.players.forEach((p, i) => {
            p.score += added[i];
            if (bids[i] === tricks[i]) p.exact++;
        });
        this.turn = null;
        this.emit({ type: 'roundEnd', round: this.round, bids, tricks, added, scores: this.players.map(p => p.score) });
        this.log(`第${this.round}ラウンドが終わりました`);
        if (this.round >= this.rounds) return this.endGame();
        this.deal();
    }

    endGame() {
        this.phase = 'end';
        const best = Math.max(...this.players.map(p => p.score));
        this.winners = this.players.filter(p => p.score === best).map(p => p.id);
        this.emit({ type: 'end', winners: [...this.winners], scores: this.players.map(p => p.score) });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            rounds: this.rounds,
            handSize: this.handSize,
            dealer: this.round > 0 ? this.dealer() : 0,
            trump: this.trump,
            trumpCard: this.trumpCard,
            forbidden: this.forbiddenBid(),
            trickNo: this.trickNo,
            turn: this.turn,
            trick: this.trick.map(t => ({ ...t })),
            plays: this.plays.map(t => ({ ...t })),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, bid: p.bid, tricks: p.tricks, score: p.score, exact: p.exact
            }))
        };
    }

    emit(event) {
        // hands は、画面が自分の手札を追いかけるための、その時点の全員の手札（ビューには本人の分だけを渡す）
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState(), hands: this.players.map(p => [...p.hand]) });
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
