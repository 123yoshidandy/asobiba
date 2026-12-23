/**
 * ウィスト（Whist）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'9C'・'TD'・'JS'・'AH'）。T は10。スートは C♣・D♦・S♠・H♥
 * 席は時計回りに 0→1→2→3。向かい合う席（0と2、1と3）が組
 *
 * ルール
 * - 2〜A の52枚。4人で、向かい合う2人が組。親の左隣から時計回りに1枚ずつ、13枚ずつ配る
 * - 最後に配られる札（親の13枚目）を全員に見せる。そのスートがこの配りの切り札になる。親は、最初の自分の番まで、その札を手元に置く
 * - 親の左隣が最初のトリックを始める。そのあとは、トリックを取った人が始める。13回のトリックを行う
 * - 最初に出されたスートを持っていれば、それを出す（マスト・フォロー）。なければ何を出してもよい（切り札を出してもよい）
 * - トリックは、切り札が出ていれば一番強い切り札、なければ最初のスートの一番高い札を出した人が取る（強さは 2 < … < K < A）
 * - 得点：6トリックまでは数えず、7トリック目から1トリックにつき1点（7トリックで1点、13トリックなら7点）
 * - 先に目標の点（5点・7点・10点）に着いた組の勝ち
 *
 * 公式ルールにないので、次のように決めた
 * - オナー（切り札の A・K・Q・J を持つ組が得る加点）は使わない。トリックの数だけで決まるようにした
 * - 最初の親になる席は決めておく（1回目は席3。そのあとは時計回りに替わる）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 4;
export const HAND_SIZE = 13;
export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const TARGETS = [5, 7, 10];
export const DEFAULT_TARGET = 7;
export const FIRST_DEALER = 3;
const MAX_LOGS = 200;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['card'] };

export const normalizeTarget = (value) => (TARGETS.includes(Number(value)) ? Number(value) : DEFAULT_TARGET);
export const SUIT_NAMES = { C: 'クラブ', D: 'ダイヤ', S: 'スペード', H: 'ハート' };
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const teamOf = (seat) => seat % 2;
export const partnerOf = (seat) => (seat + 2) % 4;
export const suitOf = (card) => card[1];
export const rankIndex = (card) => RANKS.indexOf(card[0]);
export const rankName = (card) => (card[0] === 'T' ? '10' : card[0]);
const SUIT_MARKS = { C: '♣', D: '♦', S: '♠', H: '♥' };
export const cardText = (card) => `${SUIT_MARKS[card[1]]}${rankName(card)}`;

// 札の強さ。trump：切り札、led：最初のスート（切り札でも最初のスートでもない札は 0 = 勝てない）
export function cardPower(card, trump, led) {
    const suit = suitOf(card);
    if (suit === trump) return 100 + rankIndex(card);
    return suit === led ? 10 + rankIndex(card) : 0;
}

// 札の価値（出す順や捨てる札を決める物差し。最初のスートに関係なく、切り札が一番高い）
export const cardValue = (card, trump) => (suitOf(card) === trump ? 100 + rankIndex(card) : rankIndex(card));

// 手札の並び：切り札を左に、ほかのスートはスートごとに、どれも強い順
export function sortCards(cards, trump = null) {
    const group = (card) => (suitOf(card) === trump ? -1 : SUITS.indexOf(suitOf(card)));
    return [...cards].sort((a, b) => group(a) - group(b) || rankIndex(b) - rankIndex(a));
}

// トリックを取る人
export function trickWinner(trick, trump) {
    const led = suitOf(trick[0].card);
    return trick.reduce((best, t) => (cardPower(t.card, trump, led) > cardPower(best.card, trump, led) ? t : best)).seat;
}

// 出せる札。最初のスートを持っていれば、それだけ
export function legalCards(hand, trick) {
    if (trick.length === 0) return [...hand];
    const led = suitOf(trick[0].card);
    const follow = hand.filter(c => suitOf(c) === led);
    return follow.length > 0 ? follow : [...hand];
}

// 1回の配りの得点：組ごとのトリックの数から、点を受ける組とその点（6トリックを超えた分が点になる）
export function handScore(teamTricks) {
    const team = teamTricks[0] > teamTricks[1] ? 0 : 1;
    return { team, points: Math.max(0, teamTricks[team] - 6) };
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, target }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], tricks: 0
        }));
        this.scores = [0, 0];        // 組ごとの得点（組0：席0と2、組1：席1と3）
        this.round = 0;              // 何回目の配りか
        this.dealer = null;
        this.phase = 'play';         // play：出す / end：終わり
        this.trumpCard = null;       // 最後に配られた札（表向き）
        this.trump = null;           // 切り札のスート
        this.trumpHeld = true;       // 親がまだ表向きの札を手元に置いているか（親が出すと false）
        this.trick = [];             // 場のトリック [{ seat, card }]
        this.trickNo = 0;
        this.tricksDone = [];        // この配りで終わったトリック [{ plays, winner }]
        this.played = [];            // この配りで出された札
        this.teamTricks = [0, 0];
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

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    // 出せる札
    legalFor(seat) {
        if (this.phase === 'play' && seat === this.turn) return legalCards(this.players[seat].hand, this.trick);
        return [];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type !== 'play' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.play(playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'play', card }：手番の人が1枚出す
    play(seat, { card }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const player = this.players[seat];
        if (typeof card !== 'string' || !player.hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).includes(card)) return this.fail('出された札のスートを出してください');
        player.hand.splice(player.hand.indexOf(card), 1);
        if (card === this.trumpCard) this.trumpHeld = false;
        this.trick.push({ seat, card });
        this.played.push(card);
        this.emit({ type: 'play', seat, card });
        if (this.trick.length < PLAYERS) {
            this.turn = (seat + 1) % PLAYERS;
            return true;
        }
        this.finishTrick();
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        this.dealer = (FIRST_DEALER + this.round - 1) % PLAYERS;
        const deck = shuffle([...DECK], this.random);
        const hands = [[], [], [], []];
        // 親の左隣から1枚ずつ。最後の札は親に届く
        deck.forEach((card, i) => hands[(this.dealer + 1 + i) % PLAYERS].push(card));
        this.trumpCard = deck[deck.length - 1];
        this.trump = suitOf(this.trumpCard);
        this.trumpHeld = true;
        this.players.forEach((p, seat) => {
            p.hand = sortCards(hands[seat], this.trump);
            p.tricks = 0;
        });
        this.trick = [];
        this.trickNo = 1;
        this.tricksDone = [];
        this.played = [];
        this.teamTricks = [0, 0];
        this.phase = 'play';
        this.turn = (this.dealer + 1) % PLAYERS;
        this.emit({ type: 'deal', round: this.round, dealer: this.dealer, trumpCard: this.trumpCard });
        this.log(`第${this.round}回：親は${this.players[this.dealer].name}、切り札は${SUIT_NAMES[this.trump]}（${this.players[this.dealer].name}の最後の札は${SUIT_NAMES[this.trump]}の${rankName(this.trumpCard)}）`);
    }

    finishTrick() {
        const winner = trickWinner(this.trick, this.trump);
        const cards = this.trick.map(t => ({ ...t }));
        this.teamTricks[teamOf(winner)]++;
        this.players[winner].tricks++;
        this.tricksDone.push({ plays: cards, winner });
        this.trick = [];
        this.emit({ type: 'trick', winner, cards, trickNo: this.trickNo });
        const shown = cards.map(t => `${this.players[t.seat].name} ${cardText(t.card)}`).join('、');
        this.log(`${this.trickNo}トリック目：${shown} → ${this.players[winner].name}が取る`);
        if (this.trickNo < HAND_SIZE) {
            this.trickNo++;
            this.turn = winner;
            return;
        }
        this.finishHand();
    }

    // 1回の配りの終わり：得点を足す
    finishHand() {
        const { team, points } = handScore(this.teamTricks);
        this.scores[team] += points;
        this.turn = null;
        this.emit({
            type: 'handEnd', round: this.round, trump: this.trump, teamTricks: [...this.teamTricks], team, points, scores: [...this.scores]
        });
        this.log(`${points > 0 ? `${this.players[team].name}と${this.players[team + 2].name}の組が${points}点（${this.teamTricks[team]}トリック）` : '点は動かず'}`);
        if (this.scores.some(s => s >= this.options.target)) return this.endGame();
        this.deal();
    }

    endGame() {
        this.phase = 'end';
        const team = this.scores[0] >= this.options.target ? 0 : 1;
        this.winners = [team, team + 2];
        this.emit({ type: 'end', winners: [...this.winners], scores: [...this.scores] });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の組の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            dealer: this.dealer,
            target: this.options.target,
            scores: [...this.scores],
            trump: this.trump,
            trumpCard: this.trumpCard,
            trumpHeld: this.trumpHeld,
            turn: this.turn,
            trickNo: this.trickNo,
            trick: this.trick.map(t => ({ ...t })),
            tricksDone: this.tricksDone.map(t => ({ plays: t.plays.map(p => ({ ...p })), winner: t.winner })),
            played: [...this.played],
            teamTricks: [...this.teamTricks],
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, tricks: p.tricks }))
        };
    }

    // 手札は本人にしか見せないので、イベントには全員分を付けておき、ビューを作るときに本人の分だけにする
    emit(event) {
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
