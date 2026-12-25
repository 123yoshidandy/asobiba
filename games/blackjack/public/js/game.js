/**
 * ブラックジャックのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（シューの並びはシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'7D'・'TH'・'KC'）。T は10。スートは S♠・H♥・D♦・C♣
 * 席は 0 から。ディーラーは席ではなく、サーバー（このクラス）が進める
 *
 * ルール
 * - 1〜5人の席が、ディーラーと1対1で勝負する（席どうしは競わない）。全員が同時に進める
 * - 初期チップは 1000。ラウンドの初めに、全員がベットする（10 から、手持ちか 500 まで）
 * - 各席に2枚、ディーラーに2枚（1枚は伏せる）。席の札は全員に見える
 * - 手番はなく、各席が同時に、ヒット（1枚引く）・スタンド（やめる）・ダブルダウン・スプリットを選ぶ
 *   - ダブルダウン：最初の2枚のとき、ベットを倍にして、あと1枚だけ引いて終わる（スプリットした手でもできる）
 *   - スプリット：同じ数え方の2枚（10・J・Q・K はどれも10）のとき、ベットを足して2つの手に分ける（1回まで）
 *     分けたエースは、1枚ずつ引いて終わる。分けた手の 21 は、ブラックジャックではなく、ふつうの 21
 * - 21 を超えたらバスト（その手の負け）。21 ちょうどは、そこで終わる
 * - ディーラーは 16 までヒットし、17 でスタンド（ソフト17は設定。既定はスタンド）。全員がバストかブラックジャックなら引かない
 * - 勝つと賭け金と同じだけ（等倍）、ブラックジャック（最初の2枚の 21）は 3対2。同点は賭け金が戻る
 * - ディーラーの見せ札がエースか10のときは、伏せ札を先にのぞく。ブラックジャックなら、その場で全員の勝負が決まる
 *   （ブラックジャックの人は引き分け、ほかは負け）。違えば、のぞいたことは伝えず、そのまま続ける
 * - インシュランス（ディーラーがブラックジャックのときの保険）は入れない。基本戦略では損な賭けのため
 * - ラウンド数（10・20・30）を終えるか、全員のチップがなくなるか、人間の席がすべてなくなったら終わる。最後のチップが初期より多ければ勝ち
 *
 * 「親の札を表向き」（options.exposed）
 * - ディーラーの2枚を、配ったときから表にする。そのかわり、同じ合計はディーラーの勝ち、ブラックジャックの払いは等倍
 * - ダブルダウンは、A を 11 と数えない 9〜11 のときだけ（払い戻しの釣り合いのため）
 * - ブラックジャックだけは、ディーラーのブラックジャックと重なったら引き分け（ほかのディーラーの 21 には勝つ）
 *
 * 「親が2人」（options.dealers が 2）
 * - ディーラーが2人（それぞれ2枚）。自分の手は1つで、2人と別々に勝負する。賭けは親ごとに置く（amount が親1、amount2 が親2）
 * - ダブルダウン・スプリットは、両方の賭けを同じように足す。インシュランスはない
 * - のぞいてブラックジャックだった親の賭けは、増やさない（ダブル・スプリットしても、はじめの賭けのまま）
 *
 * 時間（オンライン対戦）：ベット・手の選択・次へ、には時間があり、切れたら自動で進む
 *   ベットは前回と同じ額、手はスタンド。端末から時刻は送らせず、サーバーが付けた t（始まりからの経過ミリ秒）を記録して再現する
 *
 * 「スパニッシュ21」（options.spanish）
 * - 10 の札（絵札は残す）を抜いた48枚の組で遊ぶ
 * - プレイヤーの 21 は必ず勝ち。ブラックジャックは、親のブラックジャックと重なっても 3対2
 * - 21 の特別な配当（ダブルした手にはない）：5枚で 3対2、6枚で 2対1、7枚以上で 3対1。6-7-8 と 7-7-7 は 3対2（同じマークなら 2対1、♠なら 3対1）
 * - 親の札を表向きにする遊びとは組み合わせない
 *
 * 公式のルールの揺れは、次のように決めた
 * - サレンダー・ダブルのあとのヒット・ブラックジャック以外の特別な払い（スパニッシュ21 を除く）は入れない
 * - シューは、残りが少なくなったら（カットカード）ラウンドの初めにシャッフルし直す
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 5;
export const START_CHIPS = 1000;
export const MIN_BET = 10;
export const MAX_BET = 500;
export const BET_STEPS = [10, 50, 100, 500];
export const DECK_COUNTS = [1, 2, 6];
export const ROUND_COUNTS = [10, 20, 30];
export const SOFT17 = ['stand', 'hit'];
// 時間（ミリ秒）。オンライン対戦のサーバーだけが使う
export const TIME_LIMITS = { bet: 20000, play: 40000, result: 15000 };
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const SPANISH_DECK = DECK.filter(card => card[0] !== 'T');
const MAX_LOGS = 200;
const MAX_EVENTS = 80;
// 操作の種類ごとに、記録する項目（timeup はサーバーだけが記録する）
export const COMMAND_FIELDS = { bet: ['amount', 'amount2'], hit: [], stand: [], double: [], split: [], next: [], timeup: [] };
export const CLIENT_COMMANDS = ['bet', 'hit', 'stand', 'double', 'split', 'next'];

export const suitOf = (card) => card[1];
export const isCard = (card) => typeof card === 'string' && DECK.includes(card);
// 数え方：A は 11（あとで 1 に下がる）、10・J・Q・K は 10
export const cardValue = (card) => (card[0] === 'A' ? 11 : 'TJQK'.includes(card[0]) ? 10 : Number(card[0]));

// 手の合計。soft：A を 11 として数えている（まだ下げられる）
export function handValue(cards) {
    let total = 0;
    let aces = 0;
    for (const card of cards) {
        total += cardValue(card);
        if (card[0] === 'A') aces++;
    }
    while (total > 21 && aces > 0) {
        total -= 10;
        aces--;
    }
    return { total, soft: aces > 0 };
}

export const isBust = (cards) => handValue(cards).total > 21;
// ブラックジャック：最初の2枚の 21（スプリットした手は除く）
export const isNatural = (hand) => hand.cards.length === 2 && !hand.fromSplit && handValue(hand.cards).total === 21;

const clampInt = (value, fallback, min, max) => (Number.isInteger(value) && value >= min && value <= max ? value : fallback);

export const defaultBetFor = (chips, last = 0) => Math.min(chips, MAX_BET, Math.max(MIN_BET, last || MIN_BET));
export const betRange = (chips) => ({ min: Math.min(MIN_BET, chips), max: Math.min(MAX_BET, chips) });
// 親が2人のときの賭けの幅。min〜max は親1、min2 は親2の下限（合計は手持ちまで。手持ちが 20 未満なら半分ずつでよい）
export const betRange2 = (chips) => {
    const half = Math.min(MIN_BET, Math.floor(chips / 2));
    const min = Math.max(1, half);
    return { min, max: Math.min(MAX_BET, chips - half), min2: half, two: true };
};
// スパニッシュ21 の 21 の配当（賭け1に対する払い）。当てはまらなければ null
export function spanishBonus(cards) {
    if (handValue(cards).total !== 21) return null;
    const n = cards.length;
    if (n >= 5) return { label: `${n >= 7 ? '7枚以上' : `${n}枚`}21`, pays: n >= 7 ? 3 : n === 6 ? 2 : 1.5 };
    const ranks = cards.map(c => c[0]).sort().join('');
    if (n !== 3 || (ranks !== '678' && ranks !== '777')) return null;
    const suited = cards.every(c => suitOf(c) === suitOf(cards[0]));
    return { label: ranks === '678' ? '6-7-8' : '7-7-7', pays: !suited ? 1.5 : suitOf(cards[0]) === 'S' ? 3 : 2 };
}
// 2人目の親の賭けと勝敗も含めた、手の増減
export const handNet = (hand) => hand.net + (hand.net2 ?? 0);

export default class Game {
    // players: [{ name, isCPU, human? }]、options: { seed, decks, rounds, soft17, level, startChips }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = {
            seed,
            decks: DECK_COUNTS.includes(options.decks) ? options.decks : 6,
            rounds: clampInt(options.rounds, 20, 1, 1000000),
            soft17: options.soft17 === 'hit' ? 'hit' : 'stand',
            startChips: clampInt(options.startChips, START_CHIPS, MIN_BET, 1e12)
        };
        if (options.spanish) this.options.spanish = true; // ないもの（古い保存）は、52枚のふつうの遊び方
        if (options.exposed && !options.spanish) this.options.exposed = true; // ないもの（古い保存）は、伏せ札のある遊び方
        if (options.dealers === 2) this.options.dealers = 2; // ないものは、親は1人
        if (options.level !== undefined) this.options.level = String(options.level); // CPU の強さ（オンライン対戦で、部屋の設定を残す）
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            human: p.human ?? !p.isCPU,      // 最初から人間の席（途中で CPU に替わっても変わらない。終わり方の判定に使う）
            chips: this.options.startChips, status: 'seated', // seated：遊んでいる / broke：チップがなくなった
            hands: [], ready: false, lastBet: 0, ...(this.options.dealers === 2 && { lastBet2: 0 })
        }));
        this.dealer = [];            // ディーラーの手札。伏せ札は 2枚目
        this.dealerHidden = true;
        this.dealer2 = [];           // 親が2人のときの、2人目の手札
        this.dealer2Hidden = true;
        this.shoe = [];
        this.phase = 'bet';          // bet：ベット / play：手の選択 / result：ラウンドの結果 / end：終わり
        this.round = 0;
        this.clock = 0;              // 最後に受け付けた操作の時刻（始まりからのミリ秒。サーバーが付ける）
        this.phaseSince = 0;         // いまの段階が始まった時刻
        this.winners = [];
        this.result = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.wagered = this.players.map(() => 0); // 席ごとの賭けた合計（ダブル・スプリットも含む。強さを測るためで、保存しない）
        this.quiet = false;          // true なら、演出用のイベントとログを作らない（CPU 同士の多数回の試合用）
        this.newShoe();
        this.startRound();
    }

    isOver() {
        return this.phase === 'end';
    }

    seatsInGame() {
        return this.players.filter(p => p.status === 'seated');
    }

    // seat の今の手（まだ終わっていない最初の手）
    currentHand(seat) {
        return this.players[seat]?.hands.find(h => !h.done) ?? null;
    }

    // seat が今できること
    legalFor(seat) {
        const none = { bet: null, hit: false, stand: false, double: false, split: false, next: false };
        const player = this.players[seat];
        if (!player || this.phase === 'end' || player.status !== 'seated') return none;
        if (this.phase === 'bet') return player.hands.length === 0 ? { ...none, bet: this.two ? betRange2(player.chips) : betRange(player.chips) } : none;
        if (this.phase === 'result') return { ...none, next: !player.ready };
        const hand = this.currentHand(seat);
        if (!hand) return none;
        const first = hand.cards.length === 2;
        return {
            ...none, hit: true, stand: true,
            double: first && player.chips >= this.extraCost(hand) && this.canDoubleTotal(hand.cards),
            split: first && player.hands.length === 1 && cardValue(hand.cards[0]) === cardValue(hand.cards[1]) && player.chips >= this.extraCost(hand)
        };
    }

    get two() {
        return this.options.dealers === 2;
    }

    // 親ごとの手札
    dealerSets() {
        return this.two ? [this.dealer, this.dealer2] : [this.dealer];
    }

    dealerName(i) {
        return this.two ? `親${i + 1}` : 'ディーラー';
    }

    // ダブル・スプリットで足りるチップ。ブラックジャックだった親の賭けは増やさない
    extraCost(hand) {
        const open = (cards) => !isNatural({ cards });
        return (open(this.dealer) ? hand.bet : 0) + (this.two && open(this.dealer2) ? hand.bet2 : 0);
    }

    // 親の札が見えるときは、A を含まない 9〜11 だけ倍にできる（払い戻しの釣り合いのため）
    canDoubleTotal(cards) {
        if (!this.options.exposed) return true;
        const { total, soft } = handValue(cards);
        return !soft && total >= 9 && total <= 11;
    }

    // 今、その席の操作が必要か（ベット前・手の途中・次へを押す前）
    needsAction(seat) {
        const legal = this.legalFor(seat);
        return legal.bet !== null || legal.hit || legal.next;
    }

    // 今操作が必要な席
    actors() {
        return this.players.filter(p => this.needsAction(p.id)).map(p => p.id);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    // t：サーバーが付ける、始まりからの経過ミリ秒（段階が始まった時刻に使う）
    applyCommand(playerId, command, t) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        const before = this.clock;
        if (Number.isFinite(t)) this.clock = Math.max(this.clock, t);
        let ok;
        if (command.type === 'timeup') {
            ok = playerId === null ? this.timeup() : this.fail('今はその操作はできません');
        } else if (!this.players[playerId]) {
            ok = this.fail('参加していません');
        } else {
            const handler = { bet: this.bet, hit: this.hit, stand: this.stand, double: this.double, split: this.split, next: this.next }[command.type];
            ok = handler.call(this, playerId, command);
        }
        if (!ok) {
            this.clock = before;
            return false;
        }
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => {
            if (key === 'amount2' && !this.two) return; // 親が1人のときは、今までの記録の形
            recorded[key] = command[key];
        });
        const entry = { playerId, command: recorded };
        if (Number.isFinite(t)) entry.t = t;
        this.commands.push(entry);
        return true;
    }

    // { type: 'bet', amount }（親が2人のときは amount2 も）
    bet(seat, { amount, amount2 }) {
        const player = this.players[seat];
        if (this.phase !== 'bet') return this.fail('今はベットできません');
        if (player.status !== 'seated') return this.fail('チップがありません');
        if (player.hands.length > 0) return this.fail('ベット済みです');
        if (this.two) {
            const { min, max, min2 } = betRange2(player.chips);
            if (!Number.isInteger(amount) || amount < min || amount > max) return this.fail(`ベットは ${min}〜${max} です`);
            const max2 = Math.min(MAX_BET, player.chips - amount);
            if (!Number.isInteger(amount2) || amount2 < min2 || amount2 > max2) return this.fail(`親2へのベットは ${min2}〜${max2} です`);
        } else {
            const { min, max } = betRange(player.chips);
            if (!Number.isInteger(amount) || amount < min || amount > max) return this.fail(`ベットは ${min}〜${max} です`);
        }
        this.placeBet(player, amount, amount2);
        this.checkBets();
        return true;
    }

    // { type: 'hit' }：1枚引く
    hit(seat) {
        const hand = this.handToPlay(seat);
        if (!hand) return false;
        const player = this.players[seat];
        const card = this.draw();
        hand.cards.push(card);
        const { total } = handValue(hand.cards);
        this.emit({ type: 'hit', seat, hand: player.hands.indexOf(hand), card });
        this.log(`${player.name}：ヒット ${cardText(card)}（${this.totalText(hand.cards)}）`);
        if (total >= 21) this.finishHand(hand, total > 21 ? 'バスト' : null);
        this.checkRoundDone();
        return true;
    }

    // { type: 'stand' }：やめる
    stand(seat) {
        const hand = this.handToPlay(seat);
        if (!hand) return false;
        const player = this.players[seat];
        this.emit({ type: 'stand', seat, hand: player.hands.indexOf(hand) });
        this.log(`${player.name}：スタンド（${this.totalText(hand.cards)}）`);
        hand.done = true;
        this.checkRoundDone();
        return true;
    }

    // { type: 'double' }：ベットを倍にして、あと1枚だけ引く
    double(seat) {
        const hand = this.handToPlay(seat);
        if (!hand) return false;
        const player = this.players[seat];
        if (hand.cards.length !== 2) return this.fail('ダブルダウンは、最初の2枚のときだけです');
        if (!this.canDoubleTotal(hand.cards)) return this.fail('親の札が見えるときのダブルダウンは、合計が 9〜11 のときだけです');
        const cost = this.extraCost(hand);
        if (player.chips < cost) return this.fail('チップが足りません');
        player.chips -= cost;
        this.wagered[seat] += cost;
        if (!isNatural({ cards: this.dealer })) hand.bet *= 2;
        if (this.two && !isNatural({ cards: this.dealer2 })) hand.bet2 *= 2;
        hand.doubled = true;
        const card = this.draw();
        hand.cards.push(card);
        this.emit({ type: 'double', seat, hand: player.hands.indexOf(hand), card });
        this.log(`${player.name}：ダブルダウン ${cardText(card)}（${this.totalText(hand.cards)}）`);
        hand.done = true;
        this.checkRoundDone();
        return true;
    }

    // { type: 'split' }：同じ数え方の2枚を、2つの手に分ける（1回まで）
    split(seat) {
        const hand = this.handToPlay(seat);
        if (!hand) return false;
        const player = this.players[seat];
        if (hand.cards.length !== 2 || player.hands.length !== 1 || cardValue(hand.cards[0]) !== cardValue(hand.cards[1])) return this.fail('スプリットできません');
        const cost = this.extraCost(hand);
        if (player.chips < cost) return this.fail('チップが足りません');
        player.chips -= cost;
        this.wagered[seat] += cost;
        const aces = hand.cards[0][0] === 'A';
        // ブラックジャックだった親には、はじめの手の賭けだけが残る
        const share = (bet, cards, i) => (i === 0 || !isNatural({ cards }) ? bet : 0);
        const make = (card, i) => ({
            cards: [card, this.draw()], bet: share(hand.bet, this.dealer, i), doubled: false, fromSplit: true, done: false, outcome: null, net: 0,
            ...(this.two && { bet2: share(hand.bet2, this.dealer2, i), outcome2: null, net2: 0 })
        });
        const hands = hand.cards.map(make);
        player.hands = hands;
        hands.forEach(h => {
            // 分けたエースは1枚で終わり。21 になった手もそこで終わり
            if (aces || handValue(h.cards).total >= 21) h.done = true;
        });
        this.emit({ type: 'split', seat });
        this.log(`${player.name}：スプリット（${hands.map(h => cardText(h.cards[1])).join('・')}）`);
        this.checkRoundDone();
        return true;
    }

    // { type: 'next' }：結果を見終わった
    next(seat) {
        const player = this.players[seat];
        if (this.phase !== 'result') return this.fail('今は進められません');
        if (player.status !== 'seated' || player.ready) return this.fail('もう進めています');
        player.ready = true;
        this.checkReady();
        return true;
    }

    // 時間切れ：ベットしていない席は前回と同じ額をベット、手の途中の席はスタンド、次へを押していない席は次へ
    timeup() {
        if (this.phase === 'bet') {
            const waiting = this.seatsInGame().filter(p => p.hands.length === 0);
            if (waiting.length === 0) return false;
            waiting.forEach(p => {
                if (!this.two) return this.placeBet(p, defaultBetFor(p.chips, p.lastBet));
                const { min, max, min2 } = betRange2(p.chips);
                const amount = Math.max(min, Math.min(max, p.lastBet || MIN_BET));
                this.placeBet(p, amount, Math.max(min2, Math.min(MAX_BET, p.chips - amount, p.lastBet2 || MIN_BET)));
            });
            this.emit({ type: 'timeup' });
            this.log('時間切れ：ベットしていない席は、前回と同じ額をベット');
            this.checkBets();
            return true;
        }
        if (this.phase === 'play') {
            const waiting = this.seatsInGame().filter(p => p.hands.some(h => !h.done));
            if (waiting.length === 0) return false;
            this.emit({ type: 'timeup' });
            this.log('時間切れ：選んでいない手は、スタンド');
            waiting.forEach(p => p.hands.forEach(h => { h.done = true; }));
            this.checkRoundDone();
            return true;
        }
        if (this.phase === 'result') {
            const waiting = this.seatsInGame().filter(p => !p.ready);
            if (waiting.length === 0) return false;
            waiting.forEach(p => { p.ready = true; });
            this.checkReady();
            return true;
        }
        return false;
    }

    // ---- 進行 ----

    // 手を打てる席の、いまの手（打てなければ失敗にして null）
    handToPlay(seat) {
        if (this.phase !== 'play') {
            this.fail('今は選べません');
            return null;
        }
        const hand = this.currentHand(seat);
        if (!hand) this.fail('あなたの手は終わっています');
        return hand;
    }

    // 1組の札
    deckCards() {
        return this.options.spanish ? SPANISH_DECK : DECK;
    }

    newShoe() {
        const cards = [];
        for (let i = 0; i < this.options.decks; i++) cards.push(...this.deckCards());
        this.shoe = shuffle(cards, this.random);
        this.emit({ type: 'shuffle' });
        this.log('シューをシャッフルしました');
    }

    // シューの残りが、この枚数を下回ったら、ラウンドの初めにシャッフルし直す（カットカード）
    cutAt() {
        const total = this.deckCards().length * this.options.decks;
        return Math.min(total * 0.5, Math.max(total * 0.25, this.players.length * 6 + 12));
    }

    draw() {
        if (this.shoe.length === 0) {
            // ラウンドの途中で尽きたら、新しいシューを足す（ごくまれ）
            this.newShoe();
        }
        return this.shoe.pop();
    }

    startRound() {
        if (this.round > 0 && this.shoe.length < this.cutAt()) this.newShoe();
        this.round++;
        this.dealer = [];
        this.dealerHidden = !this.options.exposed;
        this.dealer2 = [];
        this.dealer2Hidden = !this.options.exposed;
        this.players.forEach(p => {
            p.hands = [];
            p.ready = false;
        });
        this.phase = 'bet';
        this.phaseSince = this.clock;
        this.emit({ type: 'round', round: this.round });
        this.log(`ラウンド ${this.round}/${this.options.rounds}`);
    }

    placeBet(player, amount, amount2 = 0) {
        const total = amount + (this.two ? amount2 : 0);
        player.chips -= total;
        this.wagered[player.id] += total;
        player.lastBet = amount;
        player.hands = [{ cards: [], bet: amount, doubled: false, fromSplit: false, done: false, outcome: null, net: 0 }];
        if (this.two) {
            player.lastBet2 = amount2;
            Object.assign(player.hands[0], { bet2: amount2, outcome2: null, net2: 0 });
        }
        this.emit({ type: 'bet', seat: player.id, amount, ...(this.two && { amount2 }) });
        this.log(`${player.name}：${this.two ? `親1に ${amount}・親2に ${amount2}` : amount} をベット`);
    }

    // 全員がベットしたら配る
    checkBets() {
        if (this.seatsInGame().every(p => p.hands.length > 0)) this.deal();
    }

    deal() {
        const seats = this.seatsInGame();
        const order = [];
        for (let pass = 0; pass < 2; pass++) {
            seats.forEach(p => {
                const card = this.draw();
                p.hands[0].cards.push(card);
                order.push({ to: p.id, card });
            });
            this.dealerSets().forEach((cards, i) => {
                const card = this.draw();
                cards.push(card);
                order.push({ to: i === 0 ? 'dealer' : 'dealer2', card: pass === 0 || this.options.exposed ? card : null }); // 伏せ札は、開くまで送らない
            });
        }
        this.phase = 'play';
        this.phaseSince = this.clock;
        this.emit({ type: 'deal', order });
        this.log(`配りました。${this.dealerSets().map((cards, i) => (this.options.exposed
            ? `${this.dealerName(i)}の札は ${cards.map(cardText).join(' ')}`
            : `${this.dealerName(i)}の見せ札は ${cardText(cards[0])}`)).join('、')}`);
        seats.forEach(p => {
            if (isNatural(p.hands[0])) {
                p.hands[0].done = true;
                this.log(`${p.name}：ブラックジャック`);
            }
        });
        // 見せ札がエースか10なら、伏せ札をのぞく。ブラックジャックなら、その場で決まる
        const naturals = this.dealerSets().map(cards => isNatural({ cards }));
        naturals.forEach((natural, i) => {
            if (!natural) return;
            this.reveal(i, true);
            this.log(`${this.dealerName(i)}はブラックジャックです`);
        });
        if (naturals.every(Boolean)) return this.settle();
        this.checkRoundDone();
    }

    // i 人目の親の伏せ札を開く
    reveal(i, blackjack) {
        if (i === 0) this.dealerHidden = false;
        else this.dealer2Hidden = false;
        this.emit({ type: 'reveal', card: this.dealerSets()[i][1], blackjack, ...(this.two && { dealer: i }) });
    }

    // 手が終わった：バストなどを知らせる
    finishHand(hand, why) {
        hand.done = true;
        if (why) {
            const seat = this.players.find(p => p.hands.includes(hand));
            this.emit({ type: 'bust', seat: seat.id, hand: seat.hands.indexOf(hand) });
            this.log(`${seat.name}：${why}`);
        }
    }

    checkRoundDone() {
        if (this.phase !== 'play') return;
        if (this.players.every(p => p.hands.every(h => h.done))) this.dealerTurn();
    }

    shouldDealerHit(cards = this.dealer) {
        const { total, soft } = handValue(cards);
        return total < 17 || (total === 17 && soft && this.options.soft17 === 'hit');
    }

    dealerTurn() {
        // 全員がバストかブラックジャックなら、引かない
        const live = this.players.some(p => p.hands.some(h => handValue(h.cards).total <= 21 && !isNatural(h)));
        this.dealerSets().forEach((cards, i) => {
            if (isNatural({ cards })) return; // 配ったときに開いている
            if (!this.options.exposed) {
                this.reveal(i, false);
                this.log(`${this.dealerName(i)}の伏せ札は ${cardText(cards[1])}（${this.totalText(cards)}）`);
            }
            while (live && this.shouldDealerHit(cards)) {
                const card = this.draw();
                cards.push(card);
                this.emit({ type: 'dealerHit', card, ...(this.two && { dealer: i }) });
                this.log(`${this.dealerName(i)}：ヒット ${cardText(card)}（${this.totalText(cards)}）`);
            }
        });
        this.settle();
    }

    // 1人の親に対する、手の勝敗と戻るチップ（賭け金を含む）
    judge(hand, bet, cards) {
        const dealer = handValue(cards);
        const dealerNatural = isNatural({ cards });
        const exposed = this.options.exposed === true;
        const { total } = handValue(hand.cards);
        let outcome;
        let back;
        const spanish = this.options.spanish === true;
        let bonus = null;
        if (total > 21) {
            outcome = 'bust';
            back = 0;
        } else if (isNatural(hand)) {
            const tied = dealerNatural && !spanish;
            outcome = tied ? 'push' : 'blackjack';
            back = tied ? bet : bet * (exposed ? 2 : 2.5);
        } else if (dealerNatural) {
            outcome = 'lose';
            back = 0;
        } else if (spanish && total === 21) {
            bonus = hand.doubled ? null : spanishBonus(hand.cards);
            outcome = 'win';
            back = bet * (1 + (bonus?.pays ?? 1));
        } else if (dealer.total > 21 || total > dealer.total) {
            outcome = 'win';
            back = bet * 2;
        } else if (total === dealer.total && !exposed) {
            outcome = 'push';
            back = bet;
        } else {
            outcome = 'lose';
            back = 0;
        }
        // 3対2の払いで端数（0.5）が出たら、切り捨てる
        return { outcome, back: Math.floor(back), ...(bonus && { bonus: bonus.label }) };
    }

    // 勝敗を決めて、チップを払う
    settle() {
        this.dealerHidden = false;
        this.dealer2Hidden = false;
        this.players.forEach(p => p.hands.forEach(hand => {
            const first = this.judge(hand, hand.bet, this.dealer);
            // 賭けが残っていない（ブラックジャックの親に、分けた2つめの手）ときは、勝敗をつけない
            hand.outcome = hand.bet > 0 ? first.outcome : null;
            hand.net = first.back - hand.bet;
            p.chips += first.back;
            if (first.bonus && hand.bet > 0) hand.bonus = first.bonus;
            if (!this.two) return;
            const second = this.judge(hand, hand.bet2, this.dealer2);
            hand.outcome2 = hand.bet2 > 0 ? second.outcome : null;
            hand.net2 = second.back - hand.bet2;
            p.chips += second.back;
            if (second.bonus && hand.bet2 > 0) hand.bonus = second.bonus;
        }));
        this.emit({ type: 'settle' });
        this.players.forEach(p => {
            const net = p.hands.reduce((sum, h) => sum + handNet(h), 0);
            const text = (h) => (this.two
                ? [h.outcome, h.outcome2].map((o, i) => (o ? `親${i + 1}${OUTCOME_TEXT[o]}` : '')).filter(Boolean).join('／')
                : OUTCOME_TEXT[h.outcome]) + (h.bonus ? `（${h.bonus}の配当）` : '');
            this.log(`${p.name}：${p.hands.map(text).join('・')}（${net >= 0 ? '+' : ''}${net}）→ ${p.chips}`);
        });
        this.players.forEach(p => {
            if (p.chips <= 0) p.status = 'broke';
        });
        const humans = this.players.filter(p => p.human);
        const humansOut = humans.length > 0 && humans.every(p => p.status === 'broke');
        if (this.round >= this.options.rounds || humansOut || this.seatsInGame().length === 0) return this.endGame();
        this.phase = 'result';
        this.phaseSince = this.clock;
        this.players.forEach(p => { p.ready = p.status !== 'seated'; });
    }

    // 全員が次へ進めたら、次のラウンドを始める
    checkReady() {
        if (this.phase === 'result' && this.players.every(p => p.ready)) this.startRound();
    }

    endGame() {
        const start = this.options.startChips;
        this.phase = 'end';
        this.winners = this.players.filter(p => p.chips > start).map(p => p.id);
        this.result = { standings: this.ranking(), winners: [...this.winners] };
        this.emit({ type: 'end', ranking: this.ranking() });
        this.log(this.winners.length > 0 ? `${this.winners.map(id => this.players[id].name).join('と')}が、初めより増やしました` : '初めより増えた席はありません');
    }

    // 順位（[{ seat, rank, chips }]、チップの多い順。同じ額は同じ順位）
    ranking() {
        const sorted = [...this.players].sort((a, b) => b.chips - a.chips || a.id - b.id);
        return sorted.map(p => ({ seat: p.id, rank: 1 + sorted.filter(q => q.chips > p.chips).length, chips: p.chips }));
    }

    // ---- 道具 ----

    totalText(cards) {
        const { total, soft } = handValue(cards);
        return total > 21 ? `${total}・バスト` : soft && total < 21 ? `${total - 10}/${total}` : String(total);
    }

    // 全員に見せてよい状態。ディーラーの伏せ札は、開くまで入れない（nullにする）
    publicState() {
        const shown = (cards, hidden) => ({ cards: hidden ? cards.map((card, i) => (i === 0 ? card : null)) : [...cards], hidden: hidden && cards.length > 0 });
        return {
            phase: this.phase,
            round: this.round,
            rules: { decks: this.options.decks, rounds: this.options.rounds, soft17: this.options.soft17, startChips: this.options.startChips, ...(this.options.exposed && { exposed: true }), ...(this.options.spanish && { spanish: true }), ...(this.two && { dealers: 2 }) },
            shoeLeft: this.shoe.length,
            dealer: shown(this.dealer, this.dealerHidden),
            ...(this.two && { dealer2: shown(this.dealer2, this.dealer2Hidden) }),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, chips: p.chips, status: p.status, ready: p.ready,
                betPlaced: p.hands.length > 0,
                hands: p.hands.map(h => ({ cards: [...h.cards], bet: h.bet, doubled: h.doubled, done: h.done, outcome: h.outcome, net: h.net, ...(h.bonus && { bonus: h.bonus }), ...(this.two && { bet2: h.bet2, outcome2: h.outcome2, net2: h.net2 }) }))
            }))
        };
    }

    emit(event) {
        if (this.quiet) return;
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState() });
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
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU, human: p.human })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    // 操作の記録から同じゲームを作り直す
    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command, t }, index) => {
            if (!game.applyCommand(playerId, command, t)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}

export const OUTCOME_TEXT = { blackjack: 'ブラックジャック', win: '勝ち', push: '引き分け', lose: '負け', bust: 'バスト' };
const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };
// ログに書く札の名前（♠10 など）
export const cardText = (card) => `${SUIT_MARKS[suitOf(card)]}${card[0] === 'T' ? '10' : card[0]}`;
