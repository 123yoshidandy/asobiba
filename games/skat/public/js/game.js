/**
 * スカート（Skat）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'JC'・'TD'・'AS'・'7H'）。T は10。スートは C♣・S♠・H♥・D♦。席は 0・1・2 の3人
 * ジャックの強さ・ゲームの基本の点は、クラブ → スペード → ハート → ダイヤの順（SUITS の並び）
 *
 * ルール（遊び方は README.md にも書いた。簡略化した点もそこにまとめてある）
 * - 32枚（7〜A）。3人に10枚ずつ配り、2枚を伏せて置く（スカート）。配る人は1回ごとに交代し、配る人の次の人が先手
 * - ビッド：後手の次（中手）が先手に値を言い、先手が「はい（ホールド）」か「パス」。上げ合いで降りなかったほうが、残りの1人（配った人）と同じことをする。
 *   最後まで残った1人が宣言者（1人）、残り2人が守り（組んで戦う）。値は 18・20・22・23・24・27・30… の決まった並び
 *   全員がパスしそうなときは、先手が18で宣言するか、全員パスで流す（そのゲームは0点）
 * - 宣言者は、スカートを拾って（12枚になる）2枚を捨てるか、拾わずに（ハンド）そのまま遊ぶ。そのあとゲームを決める
 *   ゲームは、クラブ・スペード・ハート・ダイヤ（そのスートとジャックが切り札）、グランド（ジャックだけが切り札）、ヌル（切り札なし。1回も取らないと勝ち）
 * - 切り札の強さ：J♣ J♠ J♥ J♦、そのあと切り札のスートの A 10 K Q 9 8 7。そのほかのスートは A 10 K Q 9 8 7（ヌルは A K Q J 10 9 8 7）
 * - プレイ：10トリック。出されたスートに従う（ジャックは切り札として数える）。なければ何を出してもよい。一番強い札が取る。取った人が次を始める
 * - カード点：A=11・10=10・K=4・Q=3・J=2、合計120点。宣言者の取った札（と、拾った・捨てた2枚）の点が61点以上なら宣言者の勝ち（ヌルは1回も取らなければ勝ち）
 * - ゲームの値：基本の点（ダイヤ9・ハート10・スペード11・クラブ12・グランド24）× 倍率。倍率は「ミット／オーネ n（宣言者が持つ上のジャックが続く数）＋1（ゲーム）」に、
 *   ハンドなら＋1、シュナイダー（勝ちで90点以上・負けで30点以下）なら＋1、シュヴァルツ（全部取る・1回も取れない）なら＋1。ヌルは固定（23・ハンドは35）
 * - 値がビッドに届かないと負け（過大ビッド）。勝てば値、負ければ値の2倍をマイナス。過大ビッドの負けは、ビッド以上で最小の基本の点の倍数の2倍
 * - 決めた回数（6・12・18）のゲームが終わったら、合計点が一番高い人の勝ち
 *
 * 簡略化したこと（README.md の「簡略化したこと」と同じ）
 * - ラムッシュ・ヌル・オーヴェール・シュナイダーやシュヴァルツの宣言・コントラ／レ・守りの点（負けたら守りに40点）は入れない
 * - シュナイダー・シュヴァルツは、宣言せず、結果としてなったときだけ倍率に足す
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 3;
export const HAND_SIZE = 10;
export const SUITS = ['C', 'S', 'H', 'D'];
export const RANKS = ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const ROUND_CHOICES = [6, 12, 18];
export const DEFAULT_ROUNDS = 6;
export const GAME_TYPES = ['C', 'S', 'H', 'D', 'G', 'N'];
export const BASE = { D: 9, H: 10, S: 11, C: 12, G: 24, N: 23 };
export const NULL_HAND_VALUE = 35;
export const WIN_POINTS = 61;
export const SCHNEIDER_POINTS = 90;
export const SCHNEIDER_LOSS_POINTS = 30;
// ビッドの値の並び：基本の点の倍数（2倍〜）と、ヌル（23・ハンドは35）。ヌル・オーヴェールの46・59は入れない
export const BID_VALUES = [...new Set([
    ...[9, 10, 11, 12, 24].flatMap(base => Array.from({ length: 11 }, (_, i) => base * (i + 2))), 23, NULL_HAND_VALUE
])].filter(v => v <= 264).sort((a, b) => a - b);
const MAX_LOGS = 200;
const MAX_EVENTS = 160;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { bid: ['value'], pass: [], take: [], hand: ['game'], discard: ['cards', 'game'], play: ['card'] };

export const GAME_NAMES = { C: 'クラブ', S: 'スペード', H: 'ハート', D: 'ダイヤ', G: 'グランド', N: 'ヌル' };
export const isSuitGame = (game) => SUITS.includes(game);

// ---- カード ----

export const suitOf = (card) => card[1];
export const isJack = (card) => card[0] === 'J';
const CARD_POINTS = { A: 11, T: 10, K: 4, Q: 3, J: 2, 9: 0, 8: 0, 7: 0 };
export const pointsOf = (card) => CARD_POINTS[card[0]];
export const sumPoints = (cards) => cards.reduce((sum, c) => sum + pointsOf(c), 0);
export const isCard = (card) => typeof card === 'string' && DECK.includes(card);

// 切り札か（ジャックは切り札。スートのゲームでは、そのスートの札も切り札。ヌルに切り札はない）
export const isTrump = (card, game) => game !== 'N' && (isJack(card) || (game !== 'G' && card[1] === game));
// 札の「スート」。切り札は T にまとめる
export const effSuit = (card, game) => (isTrump(card, game) ? 'T' : card[1]);

const SUIT_RANK = { 7: 1, 8: 2, 9: 3, Q: 4, K: 5, T: 6, A: 7 };
const NULL_RANK = { 7: 1, 8: 2, 9: 3, T: 4, J: 5, Q: 6, K: 7, A: 8 };
// 札の強さ（同じスートの中で比べる。切り札は、切り札どうしで比べる）
export function strength(card, game) {
    if (game === 'N') return NULL_RANK[card[0]];
    if (isJack(card)) return 23 - SUITS.indexOf(card[1]);
    return (isTrump(card, game) ? 10 : 0) + SUIT_RANK[card[0]];
}

// 手札の並び：ゲームが決まる前は、ジャック → 各スートの A 10 K Q 9 8 7。決まったら、切り札 → ほかのスート
export function sortHand(cards, game = null) {
    const key = (c) => {
        if (game === 'N') return [SUITS.indexOf(c[1]), -NULL_RANK[c[0]]];
        const trump = game ? isTrump(c, game) : isJack(c);
        if (trump) return [-1, -strength(c, game ?? 'G')];
        return [SUITS.indexOf(c[1]), -SUIT_RANK[c[0]]];
    };
    return [...cards].sort((a, b) => {
        const ka = key(a);
        const kb = key(b);
        return ka[0] - kb[0] || ka[1] - kb[1];
    });
}

/**
 * 出した札の順から、席ごとの出し方を数えて habits に足す。
 * 自分の側が取れなかったトリックで出した札のうち、あとで同じスートの札も出したもの（＝選べた）が chances、
 * そのうち、あとの札より強いほうを先に出していたものが wastes。ヌルは数えない
 */
export function tallyWaste(habits, plays, declarer, game) {
    if (game === 'N') return habits;
    for (let i = 0; i + PLAYERS <= plays.length; i += PLAYERS) {
        const trick = plays.slice(i, i + PLAYERS);
        const winner = trickWinner(trick, game);
        trick.forEach(({ seat, card }, j) => {
            if ((seat === declarer) === (winner === declarer)) return;
            const suit = effSuit(card, game);
            const later = plays.slice(i + j + 1).filter(p => p.seat === seat && effSuit(p.card, game) === suit);
            if (later.length === 0) return;
            habits[seat].chances++;
            if (later.every(p => strength(p.card, game) < strength(card, game))) habits[seat].wastes++;
        });
    }
    return habits;
}

// トリックを取る人：切り札があれば一番強い切り札、なければ最初のスートの一番強い札
export function trickWinner(trick, game) {
    const lead = effSuit(trick[0].card, game);
    const trumps = trick.filter(t => effSuit(t.card, game) === 'T');
    const pool = trumps.length > 0 ? trumps : trick.filter(t => effSuit(t.card, game) === lead);
    return pool.reduce((best, t) => (strength(t.card, game) > strength(best.card, game) ? t : best)).seat;
}

// 出せる札：最初のスートを持っていれば、それを出す。なければ何でも
export function legalCards(hand, trick, game) {
    if (trick.length === 0) return [...hand];
    const lead = effSuit(trick[0].card, game);
    const follow = hand.filter(c => effSuit(c, game) === lead);
    return follow.length > 0 ? follow : [...hand];
}

// ---- ゲームの値 ----

// ミット／オーネ：上のジャック（クラブから順）が、持っている限り何枚続くか（持っていなければ、持っていない限り何枚続くか）
export function spitzen(cards) {
    const held = SUITS.map(s => cards.includes(`J${s}`));
    let count = 0;
    while (count < 4 && held[count] === held[0]) count++;
    return { with: held[0], count };
}

// 倍率の中身（ゲームの値 ＝ 基本の点 × total）
export function multiplierOf({ spitzenCount, hand = false, schneider = false, schwarz = false }) {
    return { spitzen: spitzenCount, game: 1, hand: hand ? 1 : 0, schneider: schneider ? 1 : 0, schwarz: schwarz ? 1 : 0, total: spitzenCount + 1 + (hand ? 1 : 0) + (schneider ? 1 : 0) + (schwarz ? 1 : 0) };
}

export function gameValueOf(game, flags) {
    if (game === 'N') return flags.hand ? NULL_HAND_VALUE : BASE.N;
    return BASE[game] * multiplierOf(flags).total;
}

// プレイの前に分かる最低の値（ジャックとハンドだけ。シュナイダー・シュヴァルツは含めない）。cards：宣言者の12枚（ハンドは手札10枚＋スカート）
export const minGameValue = (game, cards, hand = false) => gameValueOf(game, { spitzenCount: spitzen(cards).count, hand });

// ハンドのゲームの値の幅。伏せた2枚に入りうる組をすべて調べる（hand10：手札の10枚。シュナイダー・シュヴァルツは含めない）
export function handValueRange(game, hand10) {
    const unseen = DECK.filter(c => !hand10.includes(c));
    let min = Infinity;
    let max = 0;
    unseen.forEach((first, i) => unseen.slice(i + 1).forEach((second) => {
        const value = minGameValue(game, [...hand10, first, second], true);
        min = Math.min(min, value);
        max = Math.max(max, value);
    }));
    return { min, max };
}

// ビッドの値の並びで、standing より大きい最小の値（なければ null）
export const nextBid = (standing) => BID_VALUES.find(v => v > standing) ?? null;

// ゲームの終わりの点の計算。points：宣言者のカード点（取ったトリックと、2枚のスカート）、tricks：宣言者が取ったトリックの数
export function scoreDeal({ game, hand, bid, spitzenCount, points, tricks }) {
    if (game === 'N') {
        const value = gameValueOf('N', { hand });
        const overbid = value < bid;
        const won = tricks === 0 && !overbid;
        return { game, won, overbid, value, mult: null, points, tricks, schneider: false, schwarz: false, delta: won ? value : -2 * value };
    }
    const wonPoints = points >= WIN_POINTS;
    const schneider = wonPoints ? points >= SCHNEIDER_POINTS : points <= SCHNEIDER_LOSS_POINTS;
    const schwarz = wonPoints ? tricks === HAND_SIZE : tricks === 0;
    const flags = { spitzenCount, hand, schneider, schwarz };
    const value = gameValueOf(game, flags);
    const overbid = value < bid;
    const won = wonPoints && !overbid;
    const lossValue = overbid ? Math.ceil(bid / BASE[game]) * BASE[game] : value;
    return { game, won, overbid, value, mult: multiplierOf(flags), points, tricks, schneider, schwarz, delta: won ? value : -2 * lossValue };
}

export const normalizeRounds = (rounds) => (ROUND_CHOICES.includes(Number(rounds)) ? Number(rounds) : DEFAULT_ROUNDS);

const BID_SAYS = { hold: 'はい', pass: 'パス' };

export default class Game {
    // players: [{ name, isCPU }]（3人）、options: { seed, rounds, cpuLevel }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, rounds: normalizeRounds(options.rounds) };
        // オンライン対戦の CPU の強さ（ルールには関わらない。保存して、読み込んだあとも同じ強さで続ける）
        if (typeof options.cpuLevel === 'string') this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], taken: [], wins: 0, score: 0, say: null
        }));
        this.round = 0;
        this.phase = 'bid';          // bid：ビッド / skat：スカートを拾うか選ぶ / discard：2枚を捨ててゲームを決める / play：出す / end：終わり
        this.dealer = 0;
        this.turn = null;
        this.bid = null;             // ビッドの進み具合 { stage, caller, listener, standing, expect }
        this.declarer = null;
        this.bidValue = 0;
        this.gameType = null;
        this.isHand = false;
        this.skat = [];              // 伏せた2枚
        this.discarded = [];         // 宣言者が捨てた2枚
        this.spitzenCards = [];      // ミット／オーネを数える宣言者の12枚
        this.trick = [];
        this.trickNo = 0;
        this.plays = [];             // 出した札の順 [{ seat, card }]（トリックの区切りは3枚ごと。ヌルで早く終わるときだけ最後が欠ける）
        this.winners = [];
        // 席ごとの「取れないトリックで、強いほうの札を出した」回数（公開の出し方だけから数える。CPU の見立て用で、保存にもビューにも入れない）
        this.habits = this.players.map(() => ({ chances: 0, wastes: 0 }));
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

    // 席の呼び名：先手（配る人の次）・中手・後手（配る人）
    forehand() {
        return (this.dealer + 1) % PLAYERS;
    }

    // 今操作が必要な人
    actors() {
        if (this.phase === 'bid' || this.phase === 'play') return [this.turn];
        if (this.phase === 'skat' || this.phase === 'discard') return [this.declarer];
        return [];
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalCards(this.players[seat].hand, this.trick, this.gameType);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handlers = {
            bid: { bid: this.callBid, pass: this.passBid },
            skat: { take: this.take, hand: this.playHand },
            discard: { discard: this.discard },
            play: { play: this.play }
        };
        const handler = handlers[this.phase]?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.actors().includes(playerId)) return this.fail('あなたの番ではありません');
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => {
            if (command[key] !== undefined) recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key];
        });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // ---- ビッド ----

    // { type: 'bid', value }：言う側は値を上げる、答える側は「はい」（値は要らない）、先手の最後の宣言は18でやる
    callBid(seat, { value }) {
        const b = this.bid;
        const name = this.players[seat].name;
        if (b.expect === 'call') {
            if (!Number.isInteger(value) || !BID_VALUES.includes(value)) return this.fail('ビッドの値が正しくありません');
            if (value <= b.standing) return this.fail(`${b.standing} より大きい値にします`);
            b.standing = value;
            b.expect = 'answer';
            this.turn = b.listener;
            this.players[seat].say = String(value);
            this.log(`${name}：${value}`);
            this.emit({ type: 'bid', seat, value, kind: 'call' });
            return true;
        }
        if (b.expect === 'answer') {
            b.expect = 'call';
            this.turn = b.caller;
            this.players[seat].say = BID_SAYS.hold;
            this.log(`${name}：はい（${b.standing}）`);
            this.emit({ type: 'bid', seat, value: b.standing, kind: 'hold' });
            return true;
        }
        // decide：全員がパスしたあと、先手が18でやる
        b.standing = BID_VALUES[0];
        this.players[seat].say = String(b.standing);
        this.log(`${name}：${b.standing}でやる`);
        this.emit({ type: 'bid', seat, value: b.standing, kind: 'decide' });
        this.finishBidding(seat);
        return true;
    }

    // { type: 'pass' }：降りる
    passBid(seat) {
        const b = this.bid;
        const name = this.players[seat].name;
        this.players[seat].say = BID_SAYS.pass;
        this.log(`${name}：パス`);
        this.emit({ type: 'bid', seat, value: b.standing, kind: 'pass' });
        if (b.expect === 'decide') {
            this.log('全員がパスしたので、流れました');
            this.emit({ type: 'allPass' });
            this.finishDeal({ allPass: true });
            return true;
        }
        // 降りた側の相手が、その段階の勝ち
        this.endStage(b.expect === 'call' ? b.listener : b.caller);
        return true;
    }

    // 段階の勝者が決まった：1段目なら、後手と勝者の2段目へ。2段目なら、宣言者が決まる
    endStage(winner) {
        const b = this.bid;
        if (b.stage === 1) {
            b.stage = 2;
            b.caller = this.dealer;
            b.listener = winner;
            b.expect = 'call';
            this.turn = b.caller;
            return;
        }
        if (b.standing === 0) {
            // だれもビッドしなかった：先手が18でやるか、流すか
            b.expect = 'decide';
            b.caller = null;
            b.listener = winner;
            this.turn = winner;
            return;
        }
        this.finishBidding(winner);
    }

    finishBidding(winner) {
        this.declarer = winner;
        this.bidValue = this.bid.standing;
        this.phase = 'skat';
        this.turn = null;
        this.players.forEach(p => { p.say = null; });
        this.players[winner].say = String(this.bidValue);
        this.log(`${this.players[winner].name}が宣言者になりました（${this.bidValue}）`);
        this.emit({ type: 'declarer', seat: winner, bid: this.bidValue });
    }

    // ---- スカートとゲームの決定 ----

    // { type: 'take' }：スカートを拾う（12枚になる）
    take(seat) {
        const player = this.players[seat];
        player.hand = sortHand([...player.hand, ...this.skat]);
        this.phase = 'discard';
        this.log(`${player.name}がスカートを拾いました`);
        this.emit({ type: 'take', seat, skat: [...this.skat], hand: [...player.hand] });
        return true;
    }

    // { type: 'hand', game }：スカートを拾わずに、ゲームを決める（ハンド）
    playHand(seat, { game }) {
        if (!GAME_TYPES.includes(game)) return this.fail('ゲームの種類が正しくありません');
        this.isHand = true;
        this.discarded = [...this.skat];
        this.spitzenCards = [...this.players[seat].hand, ...this.skat];
        this.startPlay(seat, game);
        return true;
    }

    // { type: 'discard', cards: [2枚], game }：2枚を捨てて、ゲームを決める
    discard(seat, { cards, game }) {
        const hand = this.players[seat].hand;
        if (!GAME_TYPES.includes(game)) return this.fail('ゲームの種類が正しくありません');
        if (!Array.isArray(cards) || cards.length !== 2 || new Set(cards).size !== 2) return this.fail('捨てる札を2枚選んでください');
        if (!cards.every(c => hand.includes(c))) return this.fail('持っていない札です');
        this.spitzenCards = [...hand];
        this.discarded = sortHand(cards);
        this.players[seat].hand = hand.filter(c => !cards.includes(c));
        this.startPlay(seat, game);
        return true;
    }

    startPlay(seat, game) {
        this.gameType = game;
        this.players.forEach(p => { p.hand = sortHand(p.hand, game); p.say = null; });
        this.phase = 'play';
        this.trickNo = 1;
        this.trick = [];
        this.turn = this.forehand();
        const label = `${GAME_NAMES[game]}${this.isHand ? '（ハンド）' : ''}`;
        this.log(`${this.players[seat].name}：${label}で遊びます`);
        this.emit({ type: 'declare', seat, game, isHand: this.isHand, hands: this.players.map(p => [...p.hand]) });
    }

    // ---- プレイ ----

    // { type: 'play', card }：手番の人が1枚出す
    play(seat, { card }) {
        if (!this.players[seat].hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).includes(card)) return this.fail(this.whyIllegal(seat, card));
        const player = this.players[seat];
        player.hand.splice(player.hand.indexOf(card), 1);
        this.trick.push({ seat, card });
        this.plays.push({ seat, card });
        this.emit({ type: 'play', seat, card });
        if (this.trick.length < PLAYERS) {
            this.turn = (seat + 1) % PLAYERS;
            return true;
        }
        this.finishTrick();
        return true;
    }

    whyIllegal(seat, card) {
        const lead = effSuit(this.trick[0].card, this.gameType);
        if (effSuit(card, this.gameType) !== lead) return lead === 'T' ? '切り札を出してください' : '出されたスートを出してください';
        return 'その札は出せません';
    }

    finishTrick() {
        const winner = trickWinner(this.trick, this.gameType);
        const cards = this.trick.map(t => t.card);
        this.players[winner].taken.push(...cards);
        this.players[winner].wins++;
        this.emit({ type: 'trick', winner, cards: this.trick.map(t => ({ ...t })), points: sumPoints(cards), trickNo: this.trickNo });
        this.trick = [];
        // ヌルは、宣言者が1回でも取ったらそこで終わり
        if (this.gameType === 'N' && winner === this.declarer) return this.finishDeal({});
        if (this.players[winner].hand.length > 0) {
            this.trickNo++;
            this.turn = winner;
            return;
        }
        this.finishDeal({});
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        const deck = shuffle([...DECK], this.random);
        this.dealer = (this.round + 1) % PLAYERS;      // 1ゲーム目は席2が配る（席0が先手）
        this.players.forEach(p => {
            p.hand = sortHand(deck.splice(0, HAND_SIZE));
            p.taken = [];
            p.wins = 0;
            p.say = null;
        });
        this.skat = deck.splice(0, 2);
        this.discarded = [];
        this.spitzenCards = [];
        this.declarer = null;
        this.bidValue = 0;
        this.gameType = null;
        this.isHand = false;
        this.trick = [];
        this.trickNo = 0;
        this.plays = [];
        const caller = (this.dealer + 2) % PLAYERS;
        this.bid = { stage: 1, caller, listener: this.forehand(), standing: 0, expect: 'call' };
        this.phase = 'bid';
        this.turn = caller;
        this.log(`第${this.round}ゲーム`);
        this.emit({ type: 'deal', round: this.round, hands: this.players.map(p => [...p.hand]) });
    }

    // ゲームの終わり：点を数えて足し、決めた回数に着いたら終わり、そうでなければ次を配る
    finishDeal({ allPass = false }) {
        const round = this.round;
        let result = null;
        const deltas = this.players.map(() => 0);
        let skat = [...this.skat];
        if (!allPass) {
            const declarer = this.declarer;
            tallyWaste(this.habits, this.plays, declarer, this.gameType);
            const points = sumPoints(this.players[declarer].taken) + sumPoints(this.discarded);
            const tricks = this.players[declarer].wins;
            result = scoreDeal({ game: this.gameType, hand: this.isHand, bid: this.bidValue, spitzenCount: spitzen(this.spitzenCards).count, points, tricks });
            result.spitzenWith = spitzen(this.spitzenCards).with;
            result.defenderPoints = 120 - points;
            deltas[declarer] = result.delta;
            skat = [...this.discarded];
            this.log(`${this.players[declarer].name}：${GAME_NAMES[this.gameType]} ${result.won ? '勝ち' : '負け'}（${result.delta > 0 ? '+' : ''}${result.delta}点）`);
        }
        this.players.forEach((p, i) => { p.score += deltas[i]; });
        this.turn = null;
        this.phase = 'done';
        this.emit({
            type: 'roundEnd', round, allPass, declarer: allPass ? null : this.declarer, game: this.gameType, isHand: this.isHand, bid: this.bidValue,
            result, deltas, skat, scores: this.players.map(p => p.score)
        });
        if (round >= this.options.rounds) return this.endGame();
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
            rounds: this.options.rounds,
            dealer: this.dealer,
            turn: this.turn,
            bid: this.bid ? { ...this.bid } : null,
            declarer: this.declarer,
            bidValue: this.bidValue,
            gameType: this.gameType,
            isHand: this.isHand,
            trickNo: this.trickNo,
            trick: this.trick.map(t => ({ ...t })),
            plays: this.plays.map(p => ({ ...p })),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, score: p.score, say: p.say,
                wins: p.wins, points: sumPoints(p.taken)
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
            options: structuredClone(this.options),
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
