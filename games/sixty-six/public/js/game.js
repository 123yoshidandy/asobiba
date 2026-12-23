/**
 * シックスティシックス（Sixty-six）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'9C'・'TD'・'KS'・'AH'）。T は10。スートは C♣・D♦・S♠・H♥
 * 席は 0 と 1 の2人
 *
 * ルール
 * - 9・J・Q・K・10・A の24枚（強さもこの順）。札の点：A 11・10 10・K 4・Q 3・J 2・9 0（全部で120点）
 * - 1回の配り：各自に6枚。次の1枚を表向きにして山札の一番下に置く（そのスートが切り札）。山札は12枚（表向きの札を含む）
 * - 子（親でない人）が先に出す。山札があって閉じていないあいだは、出す札に決まりはない（スートについていかなくてよい）
 * - トリックは、同じスートなら高いほう、切り札が出ていれば切り札が取る。取った人が札の点を得て、次に出す
 * - 山札が残っているあいだは、トリックのあとに、取った人が先に1枚、負けた人が次の1枚を引く（最後の1枚は表向きの切り札）
 * - マリッジ：自分が先に出すとき、同じスートの K と Q を持っていて、すでにトリックを1つ以上取っていれば、
 *   K か Q を出しながら宣言できる。20点（切り札のスートなら40点）。すぐに点になる
 * - 切り札の9の交換：自分が先に出す前に、山札が3枚以上あって閉じていなければ、切り札の9を表向きの切り札と取り替えられる
 * - 山札を閉じる：自分が先に出す前に、山札が2枚以上あれば閉じられる。閉じたあと（と、山札がなくなったあと）は、
 *   引かない。出す人は、最初のスートを持っていればそれを出し、勝てる札があれば勝てる札を出す。持っていなければ切り札を出す（あれば）
 * - 66点に着いた人がその配りに勝つ（点は自動で数え、着いたらすぐ終わる）
 *   勝ち点（ゲーム点）：負けた人が33点以上なら1点、33点に満たなければ2点、1つもトリックを取っていなければ3点
 *   閉じた人が66点に着かなければ、相手に2点（閉じたとき相手がトリックを1つも取っていなければ3点）
 *   最後の札まで出して、だれも66点に着かなかったら（閉じていなければ）最後のトリックを取った人に1点
 * - ゲーム点が目標（3・5・7点）に先に着いた人の勝ち。親は配りごとに交代する
 *
 * 公式ルールにないので、次のように決めた
 * - 最初の親は席1（自分が子で先に出す）
 * - 最後のトリックの10点ボーナスは使わない
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 2;
export const HAND_SIZE = 6;
export const SUITS = ['C', 'D', 'S', 'H'];
export const RANKS = ['9', 'J', 'Q', 'K', 'T', 'A'];
export const CARD_POINTS = { 9: 0, J: 2, Q: 3, K: 4, T: 10, A: 11 };
export const GOAL = 66;
export const TARGETS = [3, 5, 7];
export const DEFAULT_TARGET = 7;
export const FIRST_DEALER = 1;
const MAX_LOGS = 200;
const MAX_EVENTS = 160;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['card', 'marry'], swap: [], close: [] };

export const normalizeTarget = (value) => (TARGETS.includes(Number(value)) ? Number(value) : DEFAULT_TARGET);
export const SUIT_NAMES = { C: 'クラブ', D: 'ダイヤ', S: 'スペード', H: 'ハート' };
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const suitOf = (card) => card[1];
export const rankIndex = (card) => RANKS.indexOf(card[0]);
export const pointsOf = (card) => CARD_POINTS[card[0]];
export const otherSeat = (seat) => 1 - seat;

// 手札の並び：切り札を左に、そのあとスートの順。同じスートは強い順
export function sortCards(cards, trump = null) {
    const group = (card) => (suitOf(card) === trump ? -1 : SUITS.indexOf(suitOf(card)));
    return [...cards].sort((a, b) => group(a) - group(b) || rankIndex(b) - rankIndex(a));
}

// トリックを取る人（2人の2枚）
export function trickWinner(trick, trump) {
    const [a, b] = trick;
    if (suitOf(b.card) === suitOf(a.card)) return rankIndex(b.card) > rankIndex(a.card) ? b.seat : a.seat;
    return suitOf(b.card) === trump ? b.seat : a.seat;
}

// 出せる札。strict（山札を閉じた・山札がなくなった）のとき、受ける側は、最初のスートについて、勝てる札があれば勝てる札を出す
export function legalCards(hand, trick, trump, strict) {
    if (trick.length === 0 || !strict) return [...hand];
    const led = trick[0].card;
    const follow = hand.filter(c => suitOf(c) === suitOf(led));
    if (follow.length > 0) {
        const higher = follow.filter(c => rankIndex(c) > rankIndex(led));
        return higher.length > 0 ? higher : follow;
    }
    const trumps = hand.filter(c => suitOf(c) === trump);
    return trumps.length > 0 ? trumps : [...hand];
}

// 先に出すときにマリッジを宣言できる札（K か Q で、同じスートのもう一方も持っている）
export function marriageCards(hand) {
    return hand.filter(c => (c[0] === 'K' || c[0] === 'Q') && hand.includes(`${c[0] === 'K' ? 'Q' : 'K'}${suitOf(c)}`));
}

export const marriagePoints = (suit, trump) => (suit === trump ? 40 : 20);

// 勝った配りの得点（ゲーム点）：負けた人の点とトリックの数から
export function dealGain(loserPoints, loserTricks) {
    if (loserTricks === 0) return 3;
    return loserPoints < 33 ? 2 : 1;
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
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], tricks: 0, points: 0
        }));
        this.gamePoints = [0, 0];
        this.round = 0;
        this.dealer = null;
        this.phase = 'play';         // play：配りの途中 / end：終わり
        this.trump = null;
        this.stock = [];             // 山札（先頭が上。最後の1枚が表向きの切り札）
        this.closedBy = null;        // 山札を閉じた人
        this.closeOppTricks = 0;     // 閉じたときの、相手のトリックの数
        this.trick = [];             // 場のトリック [{ seat, card }]
        this.tricksDone = [];        // この配りで終わったトリック [{ plays, winner }]
        this.played = [];            // この配りで出された札
        this.melds = [];             // 宣言したマリッジ [{ seat, suit, points }]
        this.swaps = [];             // 9の交換 [{ seat, took, gave }]
        this.turn = null;
        this.lastWinner = null;      // 最後に取った人
        this.dealResult = null;      // 今の配りの結果（終わるまで null。次の配りが始まると消える）
        this.lastDeal = null;        // 最後に終わった配りの結果
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.quiet = false;          // true のあいだは、ログ・イベントを残さず、配りが終わったら止まる（CPU の読み用）
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 山札を閉じた、または山札がなくなった（スートについて、勝てる札を出す決まり）
    isStrict() {
        return this.closedBy !== null || this.stock.length === 0;
    }

    trumpCard() {
        return this.stock.length > 0 ? this.stock.at(-1) : null;
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' && this.turn !== null ? [this.turn] : [];
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalCards(this.players[seat].hand, this.trick, this.trump, this.isStrict());
    }

    // 先に出す人が、マリッジを宣言できる札
    marriageFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn || this.trick.length > 0 || this.players[seat].tricks === 0) return [];
        return marriageCards(this.players[seat].hand);
    }

    canSwap(seat) {
        return this.phase === 'play' && seat === this.turn && this.trick.length === 0 && this.closedBy === null
            && this.stock.length >= 3 && this.players[seat].hand.includes(`9${this.trump}`);
    }

    canClose(seat) {
        return this.phase === 'play' && seat === this.turn && this.trick.length === 0 && this.closedBy === null && this.stock.length >= 2;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (command.marry !== undefined && typeof command.marry !== 'boolean') return this.fail('操作が正しくありません');
        const handler = { play: this.play, swap: this.swap, close: this.close }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        if (!this.quiet) {
            const recorded = { type: command.type };
            COMMAND_FIELDS[command.type].forEach(key => { if (command[key] !== undefined) recorded[key] = command[key]; });
            this.commands.push({ playerId, command: recorded });
        }
        return true;
    }

    // { type: 'play', card, marry }：手番の人が1枚出す。marry で、先に出すときにマリッジを宣言する
    play(seat, { card, marry = false }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const player = this.players[seat];
        if (!player.hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).includes(card)) return this.fail(this.illegalReason(player.hand));
        if (marry && !this.marriageFor(seat).includes(card)) {
            return this.fail(this.trick.length > 0 ? 'マリッジは先に出すときだけです'
                : player.tricks === 0 ? 'マリッジは、トリックを1つ取ってからです' : 'その札ではマリッジを宣言できません');
        }
        player.hand.splice(player.hand.indexOf(card), 1);
        this.trick.push({ seat, card });
        this.played.push(card);
        let meld = null;
        if (marry) {
            meld = { seat, suit: suitOf(card), points: marriagePoints(suitOf(card), this.trump) };
            this.melds.push(meld);
            player.points += meld.points;
        }
        this.emit({ type: 'play', seat, card, marry: meld ? { suit: meld.suit, points: meld.points } : null });
        if (meld) this.log(`${player.name}が${SUIT_NAMES[meld.suit]}のマリッジ（${meld.points}点）`);
        if (player.points >= GOAL) return this.finishDeal({ winner: seat, reason: 'sixtySix' });
        if (this.trick.length < PLAYERS) {
            this.turn = otherSeat(seat);
            return true;
        }
        this.finishTrick();
        return true;
    }

    // 出せない札を出そうとしたときの理由（山札を閉じたあと・なくなったあとの決まり）
    illegalReason(hand) {
        const led = suitOf(this.trick[0].card);
        return hand.some(c => suitOf(c) === led) ? `${SUIT_NAMES[led]}を出します（勝てる札があれば勝てる札）` : '切り札があれば、切り札を出します';
    }

    // { type: 'swap' }：切り札の9を、表向きの切り札と取り替える（先に出す前）
    swap(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.trick.length > 0) return this.fail('交換は先に出すときだけです');
        if (this.closedBy !== null) return this.fail('山札を閉じたあとは交換できません');
        if (this.stock.length < 3) return this.fail('山札が少ないので交換できません');
        const nine = `9${this.trump}`;
        const player = this.players[seat];
        if (!player.hand.includes(nine)) return this.fail('切り札の9を持っていません');
        const took = this.stock.pop();
        this.stock.push(nine);
        player.hand.splice(player.hand.indexOf(nine), 1, took);
        player.hand = sortCards(player.hand, this.trump);
        this.swaps.push({ seat, took, gave: nine });
        this.emit({ type: 'swap', seat, took, gave: nine });
        this.log(`${player.name}が切り札の9を、表向きの${this.cardText(took)}と交換`);
        return true;
    }

    // { type: 'close' }：山札を閉じる（先に出す前）
    close(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.trick.length > 0) return this.fail('閉じるのは先に出すときだけです');
        if (this.closedBy !== null) return this.fail('山札はもう閉じています');
        if (this.stock.length < 2) return this.fail('山札が少ないので閉じられません');
        this.closedBy = seat;
        this.closeOppTricks = this.players[otherSeat(seat)].tricks;
        this.emit({ type: 'close', seat });
        this.log(`${this.players[seat].name}が山札を閉じました`);
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        this.dealer = (FIRST_DEALER + this.round - 1) % PLAYERS;
        const deck = shuffle([...DECK], this.random);
        this.stock = deck.splice(12);
        this.trump = suitOf(this.stock.at(-1));
        const leader = otherSeat(this.dealer);
        this.players[leader].hand = sortCards(deck.slice(0, HAND_SIZE), this.trump);
        this.players[this.dealer].hand = sortCards(deck.slice(HAND_SIZE), this.trump);
        this.players.forEach(p => { p.tricks = 0; p.points = 0; });
        this.closedBy = null;
        this.closeOppTricks = 0;
        this.trick = [];
        this.tricksDone = [];
        this.played = [];
        this.melds = [];
        this.swaps = [];
        this.lastWinner = null;
        this.dealResult = null;
        this.turn = leader;
        this.emit({ type: 'deal', round: this.round, dealer: this.dealer, trumpCard: this.trumpCard() });
        this.log(`第${this.round}回：親は${this.players[this.dealer].name}、切り札は${SUIT_NAMES[this.trump]}（表向きは${this.cardText(this.trumpCard())}）`);
    }

    finishTrick() {
        const winner = trickWinner(this.trick, this.trump);
        const loser = otherSeat(winner);
        const cards = this.trick.map(t => ({ ...t }));
        const points = cards.reduce((sum, t) => sum + pointsOf(t.card), 0);
        const player = this.players[winner];
        player.points += points;
        player.tricks++;
        this.tricksDone.push({ plays: cards, winner });
        this.trick = [];
        this.lastWinner = winner;
        this.emit({ type: 'trick', winner, cards, points });
        if (player.points >= GOAL) return this.finishDeal({ winner, reason: 'sixtySix' });
        if (this.players[0].hand.length === 0 && this.players[1].hand.length === 0) {
            // 最後まで出した
            if (this.closedBy !== null) return this.finishDeal({ winner: otherSeat(this.closedBy), reason: 'closeFail' });
            return this.finishDeal({ winner, reason: 'lastTrick' });
        }
        // 山札があって閉じていなければ、取った人が先に引く
        if (this.closedBy === null && this.stock.length > 0) {
            [winner, loser].forEach(seat => {
                const trumpTaken = this.stock.length === 1;
                const card = this.stock.shift();
                this.players[seat].hand = sortCards([...this.players[seat].hand, card], this.trump);
                this.emit({ type: 'draw', seat, trumpTaken, card: trumpTaken ? card : null });
            });
        }
        this.turn = winner;
    }

    // 1回の配りの終わり。勝ち点を足す
    finishDeal({ winner, reason }) {
        const loser = otherSeat(winner);
        const lost = this.players[loser];
        let gain;
        let kind = 'normal';
        if (this.closedBy !== null && this.closedBy !== winner) {
            // 閉じた人が66点に着けなかった
            reason = 'closeFail';
            gain = this.closeOppTricks === 0 ? 3 : 2;
        } else if (reason === 'sixtySix') {
            gain = dealGain(lost.points, lost.tricks);
            kind = gain === 3 ? 'schwarz' : gain === 2 ? 'schneider' : 'normal';
        } else {
            gain = reason === 'closeFail' ? (this.closeOppTricks === 0 ? 3 : 2) : 1;
        }
        this.gamePoints[winner] += gain;
        this.turn = null;
        this.dealResult = this.lastDeal = {
            winner, gain, reason, kind, closedBy: this.closedBy, points: this.players.map(p => p.points), tricks: this.players.map(p => p.tricks)
        };
        this.emit({ type: 'dealEnd', round: this.round, ...this.dealResult, gamePoints: [...this.gamePoints] });
        this.log(this.resultText(this.dealResult));
        if (this.gamePoints[winner] >= this.options.target) return this.endGame(winner);
        if (!this.quiet) this.deal();
        return true;
    }

    resultText({ winner, gain, reason, kind }) {
        const name = this.players[winner].name;
        const how = reason === 'sixtySix' ? `66点に着いて${kind === 'schwarz' ? '（相手はトリックなし）' : kind === 'schneider' ? '（相手は33点未満）' : ''}`
            : reason === 'closeFail' ? '山札を閉じた相手が66点に着かなかったので' : '最後のトリックを取って';
        return `${name}が${how}${gain}点`;
    }

    endGame(winner) {
        this.phase = 'end';
        this.winners = [winner];
        this.emit({ type: 'end', winners: [...this.winners], gamePoints: [...this.gamePoints] });
        this.log(`${this.players[winner].name}の勝ちです`);
        return true;
    }

    // ---- 道具 ----

    cardText(card) {
        return `${SUIT_NAMES[suitOf(card)]}の${card[0] === 'T' ? '10' : card[0]}`;
    }

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            dealer: this.dealer,
            target: this.options.target,
            gamePoints: [...this.gamePoints],
            trump: this.trump,
            trumpCard: this.trumpCard(),
            stockCount: this.stock.length,
            closedBy: this.closedBy,
            closeOppTricks: this.closeOppTricks,
            lastWinner: this.lastWinner,
            strict: this.isStrict(),
            turn: this.turn,
            trick: this.trick.map(t => ({ ...t })),
            tricksDone: this.tricksDone.map(t => ({ plays: t.plays.map(p => ({ ...p })), winner: t.winner })),
            played: [...this.played],
            melds: this.melds.map(m => ({ ...m })),
            swaps: this.swaps.map(s => ({ ...s })),
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, tricks: p.tricks, points: p.points }))
        };
    }

    // 手札は本人にしか見せないので、イベントには全員分を付けておき、ビューを作るときに本人の分だけにする
    emit(event) {
        if (this.quiet) return;
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState(), hands: this.players.map(p => [...p.hand]) });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        if (this.quiet) return;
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

    // CPU の読み用：今の配りを、見えない札（相手の手札と山札の中身）を決めて作り直した、記録を残さないゲーム
    // hands：席ごとの手札、stock：山札（先頭が上で、最後が表向きの切り札）
    static forSearch(state, hands, stock) {
        const game = Object.create(Game.prototype);
        game.options = { target: state.target };
        game.players = state.players.map((p, id) => ({ id, name: p.name, isCPU: p.isCPU, hand: [...hands[id]], tricks: p.tricks, points: p.points }));
        game.gamePoints = [...state.gamePoints];
        game.round = state.round;
        game.dealer = state.dealer;
        game.phase = 'play';
        game.trump = state.trump;
        game.stock = [...stock];
        game.closedBy = state.closedBy;
        game.closeOppTricks = state.closeOppTricks ?? 0;
        game.trick = state.trick.map(t => ({ ...t }));
        game.tricksDone = [];
        game.played = [...state.played];
        game.melds = state.melds.map(m => ({ ...m }));
        game.swaps = [];
        game.turn = state.turn;
        game.lastWinner = state.lastWinner ?? null;
        game.dealResult = null;
        game.winners = [];
        game.commands = [];
        game.logs = [];
        game.events = [];
        game.eventSeq = 0;
        game.lastError = null;
        game.quiet = true;
        return game;
    }
}
