/**
 * スリーカードポーカーのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（山札の並びはシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'7D'・'TH'・'KC'）。T は10。スートは S♠・H♥・D♦・C♣
 * 席は 0 から。ディーラーは席ではなく、サーバー（このクラス）が進める
 *
 * ルール
 * - 1〜5人の席が、ディーラーと1対1で勝負する（席どうしは競わない）。全員が同時に進める
 * - 初期チップは 1000。ラウンドの初めに、全員が「アンティ」をベットする（10 から。ほかに、任意の「ペアプラス」）
 *   アンティを決めるときに、あとで払う「プレイ」（アンティと同じ額）の分も、手持ちに残っていなければならない
 * - 各席に3枚、ディーラーに3枚（全部伏せる）。席の札は、その席の人にだけ見える。ディーラーの札は、勝負のときに開く
 * - 自分の3枚を見て、「プレイ」（アンティと同じ額を足す）か「フォールド」（アンティを捨てる）を選ぶ
 * - 役の強さ：ストレートフラッシュ > スリーカード > ストレート > フラッシュ > ペア > ハイカード
 *   A は、いちばん強い（A K Q）ストレートにも、いちばん弱い（A 2 3）ストレートにも使える。K A 2 はストレートではない
 * - ディーラーは、Q ハイ（いちばん強い札が Q）以上の役があれば「資格あり」。なければ「資格なし」
 *   - 資格なし：アンティは等倍で勝ち、プレイは引き分け（戻る）
 *   - 資格あり：役を比べる。勝てばアンティもプレイも等倍で勝ち、同じなら引き分け（どちらも戻る）、負ければどちらも負け
 * - アンティボーナス（プレイした席に、ディーラーの手に関わらず、アンティに対して払う）：
 *   ストレート 1倍・スリーカード 4倍・ストレートフラッシュ 5倍
 * - ペアプラス（任意。フォールドしても、ディーラーの手に関わらず、自分の3枚の役だけで決まる）：
 *   ペア 1倍・フラッシュ 4倍・ストレート 6倍・スリーカード 30倍・ストレートフラッシュ 40倍。ハイカードは負け
 * - ラウンド数（10・20・30）を終えるか、全員のチップがなくなるか、人間の席がすべてなくなったら終わる
 *   席が1つだけのときは、最後のチップが初期より多ければ勝ち。席が2つ以上のときは、チップがいちばん多い席が勝ち（同じ額は同順位）
 *
 * 時間（オンライン対戦）：ベット・選択・次へ、には時間があり、切れたら自動で進む
 *   ベットは前回と同じアンティ（ペアプラスはなし）、選択は「Q-6-4 以上ならプレイ、それ未満はフォールド」
 *   端末から時刻は送らせず、サーバーが付けた t（始まりからの経過ミリ秒）を記録して再現する
 *
 * 公式のルールの揺れは、次のように決めた
 * - ペアプラスの払いは、いちばん広く使われている表（ペア 1・フラッシュ 4・ストレート 6・スリーカード 30・ストレートフラッシュ 40）
 * - アンティボーナスは、ストレート 1・スリーカード 4・ストレートフラッシュ 5
 * - 山札は、ラウンドごとに52枚を切り直す
 * - チップが「アンティの最小の2倍」（20）に足りなくなった席は、アンティを出せないので、座ったまま見ている
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 5;
export const START_CHIPS = 1000;
export const MIN_ANTE = 10;
export const MAX_ANTE = 200;
export const MAX_PAIR_PLUS = 100;
export const ANTE_STEPS = [10, 50, 100];
export const PAIR_PLUS_STEPS = [10, 50];
export const ROUND_COUNTS = [10, 20, 30];
// 時間（ミリ秒）。オンライン対戦のサーバーだけが使う
export const TIME_LIMITS = { bet: 20000, decide: 30000, result: 15000 };
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
const MAX_LOGS = 200;
const MAX_EVENTS = 80;
// 操作の種類ごとに、記録する項目（timeup はサーバーだけが記録する）
export const COMMAND_FIELDS = { bet: ['ante', 'pairPlus'], play: [], fold: [], next: [], timeup: [] };
export const CLIENT_COMMANDS = ['bet', 'play', 'fold', 'next'];

export const suitOf = (card) => card[1];
export const isCard = (card) => typeof card === 'string' && DECK.includes(card);
export const rankValue = (card) => RANKS.indexOf(card[0]) + 2; // 2〜14（A は 14）

// ---- 役 ----

export const CATEGORY = { HIGH: 0, PAIR: 1, FLUSH: 2, STRAIGHT: 3, TRIPS: 4, STRAIGHT_FLUSH: 5 };
export const CATEGORY_NAMES = ['ハイカード', 'ペア', 'フラッシュ', 'ストレート', 'スリーカード', 'ストレートフラッシュ'];
// 狭い所に書く短い名前
export const CATEGORY_SHORT = ['ハイ', 'ペア', 'フラッシュ', 'ストレート', 'スリーカード', 'Sフラッシュ'];
// アンティボーナス（プレイした席に、ディーラーの手に関わらず払う。アンティの何倍か）
export const ANTE_BONUS = [0, 0, 0, 1, 4, 5];
// ペアプラスの払い（ペアプラスの何倍か。0 は負け）
export const PAIR_PLUS_PAY = [0, 1, 4, 6, 30, 40];

// 3枚の役。{ category, kickers }（kickers：強さを比べる数の並び。大きいほうが強い）
export function evaluate(cards) {
    const values = cards.map(rankValue).sort((a, b) => b - a);
    const flush = cards.every(card => suitOf(card) === suitOf(cards[0]));
    let straightHigh = 0;
    if (values[0] - 1 === values[1] && values[1] - 1 === values[2]) straightHigh = values[0];
    else if (values[0] === 14 && values[1] === 3 && values[2] === 2) straightHigh = 3; // A 2 3（いちばん弱いストレート）
    if (straightHigh && flush) return { category: CATEGORY.STRAIGHT_FLUSH, kickers: [straightHigh] };
    if (values[0] === values[2]) return { category: CATEGORY.TRIPS, kickers: [values[0]] };
    if (straightHigh) return { category: CATEGORY.STRAIGHT, kickers: [straightHigh] };
    if (flush) return { category: CATEGORY.FLUSH, kickers: values };
    if (values[0] === values[1]) return { category: CATEGORY.PAIR, kickers: [values[0], values[2]] };
    if (values[1] === values[2]) return { category: CATEGORY.PAIR, kickers: [values[1], values[0]] };
    return { category: CATEGORY.HIGH, kickers: values };
}

// 役の比べ方：a が強ければ正、同じなら 0、弱ければ負
export function compareHands(a, b) {
    if (a.category !== b.category) return a.category - b.category;
    for (let i = 0; i < Math.max(a.kickers.length, b.kickers.length); i++) {
        const diff = (a.kickers[i] ?? 0) - (b.kickers[i] ?? 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

const RANK_LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 10: '10' };
export const valueLabel = (value) => RANK_LABEL[value] ?? String(value);

// 役の名前（short なら狭い所向けの短い名前。ハイカードは「Qハイ」のように、いちばん強い札を付ける）
export function handName(cards, { short = false } = {}) {
    if (!cards || cards.length !== 3 || cards.some(card => !card)) return '';
    const { category, kickers } = evaluate(cards);
    if (category === CATEGORY.HIGH) return `${valueLabel(kickers[0])}ハイ`;
    return (short ? CATEGORY_SHORT : CATEGORY_NAMES)[category];
}

// ディーラーが「資格あり」か：Q ハイ以上（ペア以上か、いちばん強い札が Q・K・A）
export function dealerQualifies(cards) {
    const { category, kickers } = evaluate(cards);
    return category >= CATEGORY.PAIR || kickers[0] >= 12;
}

// 基本戦略：Q-6-4 以上ならプレイ、それ未満はフォールド（ペア以上は必ずプレイ）
export function playsByQ64(cards) {
    const { category, kickers } = evaluate(cards);
    if (category >= CATEGORY.PAIR) return true;
    const limit = [12, 6, 4];
    for (let i = 0; i < 3; i++) {
        if (kickers[i] !== limit[i]) return kickers[i] > limit[i];
    }
    return true;
}

// ---- ベットの範囲 ----

const clampInt = (value, fallback, min, max) => (Number.isInteger(value) && value >= min && value <= max ? value : fallback);

// アンティの範囲。プレイの分（アンティと同じ額）も残さなければならないので、手持ちの半分まで。出せなければ null
export function anteRange(chips) {
    const max = Math.min(MAX_ANTE, Math.floor(chips / 2));
    return max >= MIN_ANTE ? { min: MIN_ANTE, max } : null;
}

// ペアプラスの上限（アンティとプレイの分を除いた残りから。0 なら賭けられない）
export const pairPlusMax = (chips, ante) => Math.max(0, Math.min(MAX_PAIR_PLUS, chips - ante * 2));

// ベットの範囲：{ min, max, pairMax }（max はペアプラスなしの上限）。出せなければ null
export function betRange(chips) {
    const range = anteRange(chips);
    return range ? { ...range, pairMax: pairPlusMax(chips, range.min) } : null;
}

export const defaultAnteFor = (chips, last = 0) => {
    const range = anteRange(chips);
    return range ? Math.min(range.max, Math.max(range.min, last || range.min)) : 0;
};

export default class Game {
    // players: [{ name, isCPU, human? }]、options: { seed, rounds, level, startChips }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = {
            seed,
            rounds: clampInt(options.rounds, 20, 1, 1000000),
            startChips: clampInt(options.startChips, START_CHIPS, MIN_ANTE * 2, 1e12)
        };
        if (options.level !== undefined) this.options.level = String(options.level); // CPU の強さ（オンライン対戦で、部屋の設定を残す）
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            human: p.human ?? !p.isCPU,      // 最初から人間の席（途中で CPU に替わっても変わらない。終わり方の判定に使う）
            chips: this.options.startChips, status: 'seated', // seated：遊んでいる / broke：チップが足りなくなった
            hand: null, ready: false, lastAnte: 0
        }));
        this.dealer = [];            // ディーラーの手札（3枚）
        this.showdown = false;       // 勝負のときに、ディーラーと全員の手を開く
        this.deck = [];
        this.phase = 'bet';          // bet：ベット / decide：プレイかフォールド / result：ラウンドの結果 / end：終わり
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
        this.wagered = this.players.map(() => 0); // 席ごとの賭けた合計（強さを測るためで、保存しない）
        this.quiet = false;          // true なら、演出用のイベントとログを作らない（CPU 同士の多数回の試合用）
        this.startRound();
    }

    isOver() {
        return this.phase === 'end';
    }

    seatsInGame() {
        return this.players.filter(p => p.status === 'seated');
    }

    // seat が今できること
    legalFor(seat) {
        const none = { bet: null, play: false, fold: false, next: false };
        const player = this.players[seat];
        if (!player || this.phase === 'end' || player.status !== 'seated') return none;
        if (this.phase === 'bet') return player.hand === null ? { ...none, bet: betRange(player.chips) } : none;
        if (this.phase === 'result') return { ...none, next: !player.ready };
        const undecided = player.hand && player.hand.decision === null;
        return { ...none, play: !!undecided, fold: !!undecided };
    }

    // 今、その席の操作が必要か（ベット前・選ぶ前・次へを押す前）
    needsAction(seat) {
        const legal = this.legalFor(seat);
        return legal.bet !== null || legal.play || legal.next;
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
            const handler = { bet: this.bet, play: this.play, fold: this.fold, next: this.next }[command.type];
            ok = handler.call(this, playerId, command);
        }
        if (!ok) {
            this.clock = before;
            return false;
        }
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        const entry = { playerId, command: recorded };
        if (Number.isFinite(t)) entry.t = t;
        this.commands.push(entry);
        return true;
    }

    // { type: 'bet', ante, pairPlus }：pairPlus は 0（なし）か 10 以上
    bet(seat, { ante, pairPlus = 0 }) {
        const player = this.players[seat];
        if (this.phase !== 'bet') return this.fail('今はベットできません');
        if (player.status !== 'seated') return this.fail('チップが足りません');
        if (player.hand !== null) return this.fail('ベット済みです');
        const range = anteRange(player.chips);
        if (!range) return this.fail('チップが足りません');
        if (!Number.isInteger(ante) || ante < range.min || ante > range.max) return this.fail(`アンティは ${range.min}〜${range.max} です`);
        const pairMax = pairPlusMax(player.chips, ante);
        if (!Number.isInteger(pairPlus) || pairPlus < 0 || (pairPlus > 0 && (pairPlus < MIN_ANTE || pairPlus > pairMax))) {
            return this.fail(pairMax < MIN_ANTE ? 'ペアプラスは賭けられません' : `ペアプラスは 0 か ${MIN_ANTE}〜${pairMax} です`);
        }
        this.placeBet(player, ante, pairPlus);
        this.checkBets();
        return true;
    }

    // { type: 'play' }：アンティと同じ額を足して、勝負する
    play(seat) {
        const hand = this.handToDecide(seat);
        if (!hand) return false;
        const player = this.players[seat];
        player.chips -= hand.ante;
        this.wagered[seat] += hand.ante;
        hand.play = hand.ante;
        hand.decision = 'play';
        this.emit({ type: 'play', seat, amount: hand.ante });
        this.log(`${player.name}：プレイ（${hand.ante} を足す）`);
        this.checkDecided();
        return true;
    }

    // { type: 'fold' }：アンティを捨てる
    fold(seat) {
        const hand = this.handToDecide(seat);
        if (!hand) return false;
        const player = this.players[seat];
        hand.decision = 'fold';
        this.emit({ type: 'fold', seat });
        this.log(`${player.name}：フォールド`);
        this.checkDecided();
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

    // 時間切れ：ベットしていない席は前回と同じアンティ、選んでいない席は Q-6-4 以上ならプレイ、次へを押していない席は次へ
    timeup() {
        if (this.phase === 'bet') {
            const waiting = this.seatsInGame().filter(p => p.hand === null);
            if (waiting.length === 0) return false;
            waiting.forEach(p => this.placeBet(p, defaultAnteFor(p.chips, p.lastAnte), 0));
            this.emit({ type: 'timeup' });
            this.log('時間切れ：ベットしていない席は、前回と同じアンティ');
            this.checkBets();
            return true;
        }
        if (this.phase === 'decide') {
            const waiting = this.seatsInGame().filter(p => p.hand && p.hand.decision === null);
            if (waiting.length === 0) return false;
            this.emit({ type: 'timeup' });
            this.log('時間切れ：選んでいない席は、Q-6-4 以上ならプレイ、それ未満はフォールド');
            waiting.forEach(p => {
                if (playsByQ64(p.hand.cards)) this.play(p.id);
                else this.fold(p.id);
            });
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

    // 選べる席の手（選べなければ失敗にして null）
    handToDecide(seat) {
        const player = this.players[seat];
        if (this.phase !== 'decide') {
            this.fail('今は選べません');
            return null;
        }
        if (!player.hand || player.hand.decision !== null) {
            this.fail('もう選んでいます');
            return null;
        }
        return player.hand;
    }

    // 山札は、ラウンドごとに52枚を切り直す
    newDeck() {
        this.deck = shuffle([...DECK], this.random);
    }

    draw() {
        return this.deck.pop();
    }

    startRound() {
        this.round++;
        this.newDeck();
        this.dealer = [];
        this.showdown = false;
        this.players.forEach(p => {
            p.hand = null;
            p.ready = false;
        });
        this.phase = 'bet';
        this.phaseSince = this.clock;
        this.emit({ type: 'round', round: this.round });
        this.log(`ラウンド ${this.round}/${this.options.rounds}`);
    }

    placeBet(player, ante, pairPlus) {
        player.chips -= ante + pairPlus;
        this.wagered[player.id] += ante + pairPlus;
        player.lastAnte = ante;
        player.hand = { cards: [], ante, pairPlus, play: 0, decision: null, outcome: null, net: 0, bonus: 0, pairPlusNet: 0, mainNet: 0 };
        this.emit({ type: 'bet', seat: player.id, ante, pairPlus });
        this.log(`${player.name}：アンティ ${ante}${pairPlus > 0 ? `・ペアプラス ${pairPlus}` : ''}`);
    }

    // 全員がベットしたら配る
    checkBets() {
        if (this.seatsInGame().every(p => p.hand !== null)) this.deal();
    }

    deal() {
        const seats = this.seatsInGame();
        const order = [];
        for (let pass = 0; pass < 3; pass++) {
            seats.forEach(p => {
                const card = this.draw();
                p.hand.cards.push(card);
                order.push({ to: p.id, card });
            });
            const card = this.draw();
            this.dealer.push(card);
            order.push({ to: 'dealer', card: null }); // ディーラーの札は、勝負まで見せない
        }
        this.phase = 'decide';
        this.phaseSince = this.clock;
        this.emit({ type: 'deal', order });
        this.log('3枚ずつ配りました');
    }

    // 全員が選んだら、勝負
    checkDecided() {
        if (this.phase !== 'decide') return;
        if (this.seatsInGame().every(p => p.hand.decision !== null)) this.settle();
    }

    // ディーラーの手を開いて、勝敗を決めて、チップを払う
    settle() {
        this.showdown = true;
        const dealerEval = evaluate(this.dealer);
        const qualifies = dealerQualifies(this.dealer);
        this.emit({ type: 'reveal', qualifies });
        this.log(`ディーラー：${handName(this.dealer)}（${qualifies ? '資格あり' : '資格なし'}）`);
        this.seatsInGame().forEach(p => {
            const hand = p.hand;
            const mine = evaluate(hand.cards);
            let back = 0;
            // ペアプラス：フォールドしても、自分の3枚の役だけで決まる
            const pairPay = PAIR_PLUS_PAY[mine.category];
            if (hand.pairPlus > 0) {
                hand.pairPlusNet = pairPay > 0 ? pairPay * hand.pairPlus : -hand.pairPlus;
                back += pairPay > 0 ? hand.pairPlus * (1 + pairPay) : 0;
            }
            if (hand.decision === 'fold') {
                hand.outcome = 'fold';
                hand.mainNet = -hand.ante;
            } else {
                hand.bonus = ANTE_BONUS[mine.category] * hand.ante;
                back += hand.bonus;
                if (!qualifies) {
                    hand.outcome = 'noqualify';
                    back += hand.ante * 2 + hand.play;     // アンティは等倍で勝ち、プレイは戻る
                    hand.mainNet = hand.ante;
                } else {
                    const cmp = compareHands(mine, dealerEval);
                    if (cmp > 0) {
                        hand.outcome = 'win';
                        back += (hand.ante + hand.play) * 2;
                        hand.mainNet = hand.ante + hand.play;
                    } else if (cmp === 0) {
                        hand.outcome = 'push';
                        back += hand.ante + hand.play;
                        hand.mainNet = 0;
                    } else {
                        hand.outcome = 'lose';
                        hand.mainNet = -(hand.ante + hand.play);
                    }
                }
            }
            hand.net = hand.mainNet + hand.bonus + hand.pairPlusNet;
            p.chips += back;
        });
        this.emit({ type: 'settle' });
        this.seatsInGame().forEach(p => {
            const hand = p.hand;
            const parts = [OUTCOME_TEXT[hand.outcome]];
            if (hand.bonus > 0) parts.push(`ボーナス +${hand.bonus}`);
            if (hand.pairPlus > 0) parts.push(`ペアプラス ${hand.pairPlusNet > 0 ? '+' : '−'}${Math.abs(hand.pairPlusNet)}`);
            this.log(`${p.name}：${handName(hand.cards)}・${parts.join('・')}（${hand.net >= 0 ? '+' : '−'}${Math.abs(hand.net)}）→ ${p.chips}`);
        });
        this.players.forEach(p => {
            if (!anteRange(p.chips)) p.status = 'broke';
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
        const top = Math.max(...this.players.map(p => p.chips));
        // 1席だけなら、初めより増えれば勝ち。2席以上なら、チップがいちばん多い席が勝ち
        this.winners = this.players.length === 1
            ? this.players.filter(p => p.chips > start).map(p => p.id)
            : this.players.filter(p => p.chips === top).map(p => p.id);
        this.result = { standings: this.ranking(), winners: [...this.winners] };
        this.emit({ type: 'end', ranking: this.ranking() });
        this.log(this.winners.length > 0 ? `${this.winners.map(id => this.players[id].name).join('と')}の勝ちです` : '初めより増えた席はありません');
    }

    // 順位（[{ seat, rank, chips }]、チップの多い順。同じ額は同じ順位）
    ranking() {
        const sorted = [...this.players].sort((a, b) => b.chips - a.chips || a.id - b.id);
        return sorted.map(p => ({ seat: p.id, rank: 1 + sorted.filter(q => q.chips > p.chips).length, chips: p.chips }));
    }

    // ---- 道具 ----

    // 全員に見せてよい状態に、隠す前の札も含めた形（game-view.js の maskState が、見る人に合わせて札を隠す）
    // 席の札は、勝負（showdown）まで、その席の人にしか見せない。ディーラーの札は、勝負まで誰にも見せない
    fullState() {
        return {
            phase: this.phase,
            round: this.round,
            showdown: this.showdown,
            rules: { rounds: this.options.rounds, startChips: this.options.startChips },
            dealer: { cards: [...this.dealer], qualifies: this.showdown ? dealerQualifies(this.dealer) : null },
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, chips: p.chips, status: p.status, ready: p.ready,
                betPlaced: p.hand !== null,
                hand: p.hand && { ...p.hand, cards: [...p.hand.cards] }
            }))
        };
    }

    emit(event) {
        if (this.quiet) return;
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.fullState() });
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

export const OUTCOME_TEXT = { win: '勝ち', push: '引き分け', lose: '負け', fold: 'フォールド', noqualify: 'ディーラー資格なし' };
const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };
// ログに書く札の名前（♠10 など）
export const cardText = (card) => `${SUIT_MARKS[suitOf(card)]}${card[0] === 'T' ? '10' : card[0]}`;
