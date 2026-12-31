/**
 * ドローポーカー（5枚）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'7D'・'TH'・'KC'）。T は10。スートは S♠・H♥・D♦・C♣。ワイルドに「ジョーカー」を選んだときだけ、ジョーカー1枚（'JK'）が加わる
 * 席は時計回りに 0→1→2→…。「親」の左隣から順に進む
 *
 * ルール
 * - 2〜5人。全員が同じチップ（1000枚）から始め、決めた回数（10・20・30回）のハンドを行う。1人以外のチップが尽きたら、そこで終わり
 * - ハンドの流れ：アンテ → 5枚ずつ配る → 1回目のベット → 札の交換 → 2回目のベット → ショーダウン
 * - アンテ：全員が5枚を出す（足りなければ、あるだけ出して「オールイン」）
 * - ベット（固定額）：1回目は10枚、2回目は20枚の単位。誰もベットしていなければ、チェック（何も出さず見送る）かベット。
 *   ベットされたら、コール（同額を出す）・レイズ（単位の分だけ上げる）・フォールド（降りる）。レイズは、1回のベットに3回まで
 * - 札の交換：親の左隣から順に、不要な札を最大3枚（Aを持っていれば最大4枚）捨てて、山札から引く。0枚（そのまま）でもよい。何枚替えたかは、全員に見える
 * - ショーダウン：残った人が札を見せ、いちばん強い役の人がポットを取る。同点なら、ポットを分ける
 *   フォールドした人の札は、開かない。みんなが降りて1人だけ残ったときも、その人の札は開かない
 * - 役（強い順）：ロイヤルフラッシュ・ストレートフラッシュ・フォーカード・フルハウス・フラッシュ・ストレート・スリーカード・ツーペア・ワンペア・ハイカード
 *   ストレートは A-2-3-4-5 も認める（5が最高）。スートに強弱はない
 *
 * 設定（options.wild）：ワイルドカードは、なし（既定）・ジョーカー1枚を足す（joker）・2のすべて（deuces）
 * - ワイルドは、どの数字・どのスートの札の代わりにもなる。手がいちばん強くなる札として数える
 * - ファイブカード（同じ数字の5枚）が、ロイヤルフラッシュより強い役になる
 * - フラッシュの中のワイルドは、手にないいちばん強い数字になる。同じ役なら、ワイルドを使った手と使わない手は同じ強さ
 *
 * 設定（options.lowball）：弱い手が勝つ（2-7ローボール）。役の順が逆になり、いちばん強いのは 7-5-4-3-2（そろっていないスート）
 * - A はいつも一番大きい数字（A-2-3-4-5 はストレートではなく、A のハイカード）。ストレートとフラッシュは役になる（＝不利）
 * - ワイルドとは併用できない。交換の枚数や賭け方は同じ
 *
 * 設定（options.badugi）：バドゥーギ。4枚で、数もマークも違う札の「低い手」を争う
 * - A はいつも一番小さい。数もマークも重ならない札の枚数が多いほど強く、同じ枚数なら大きい札から比べて小さいほうが勝ち。いちばん強いのは、マークの違う A-2-3-4
 * - 交換は3回（0〜4枚）、ベットは4回（1・2回目は10枚、3・4回目は20枚の単位）。山札が足りなくなったら、捨てた札（降りた人の手札は除く）を混ぜ直して足す
 * - ワイルド・弱い手が勝つ（2-7）とは併用できない
 *
 * 公式のルールが1つに決まっていないので、次のように決めた
 * - オールインしたとき、本人が出した分までのポット（サイドポット）に分ける。オールインの人も、札の交換には加わる
 * - チップが足りないときは、あるだけでコール（オールイン）できる。ベット・レイズは、単位の分が足りなければできない（チェック・コールだけ）
 * - 降りるのは、コールが要るときだけ（チェックできるときは降りられない）
 * - ポットを分けて1枚余ったときは、親の左隣に近い人から1枚ずつ渡す
 * - 最後の順位は、チップの多い順。同じ数なら同順位。途中でチップが尽きた人は、あとまで残った人ほど上
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const START_CHIPS = 1000;
export const ANTE = 5;
export const BET_UNITS = [10, 20];   // 1回目・2回目のベットの単位
export const MAX_RAISES = 3;
export const HAND_SIZE = 5;
export const MAX_DRAW = 3;
export const MAX_DRAW_WITH_ACE = 4;
export const BADUGI_HAND = 4;
export const BADUGI_DRAWS = 3;
export const handSize = (rules) => (rules?.badugi ? BADUGI_HAND : HAND_SIZE);
export const HAND_COUNTS = [10, 20, 30];
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const MAX_LOGS = 200;
const MAX_EVENTS = 40;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { fold: [], check: [], call: [], bet: [], raise: [], draw: ['cards'] };

export const suitOf = (card) => card[1];
export const rankValue = (card) => RANKS.indexOf(card[0]) + 2; // 2〜14（A は14）
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const JOKER = 'JK';
export const WILDS = { none: 'なし', joker: 'ジョーカー', deuces: '2の札' };
// 知らない値と、項目のない古い保存は「なし」
export const normalizeWild = (value) => (Object.hasOwn(WILDS, value) ? value : 'none');
// 役の調べ方の区別：弱い手が勝つときは 'low'、ほかはワイルドの設定
export const ruleKey = (rules) => (rules?.badugi ? 'badugi' : rules?.lowball ? 'low' : rules?.wild ?? 'none');
export const deckFor = (wild) => (wild === 'joker' ? [...DECK, JOKER] : [...DECK]);
export const isWild = (card, wild) => (card === JOKER) || (wild === 'deuces' && card[0] === '2');
export const isCard = (card) => typeof card === 'string' && (card === JOKER || DECK.includes(card));
export const maxDraw = (hand) => (hand.length === BADUGI_HAND || hand.some(c => c[0] === 'A') ? MAX_DRAW_WITH_ACE : MAX_DRAW);

// 手札の並び（強い札が左。同じ数ならスートの順）
const order = (card) => (card === JOKER ? -999 : -(rankValue(card) * 4 - SUITS.indexOf(suitOf(card))));
export const sortCards = (cards) => [...cards].sort((a, b) => order(a) - order(b));
// バドゥーギでの数（A は 1）と、並び（大きい札が左）
export const lowValue = (card) => (card[0] === 'A' ? 1 : rankValue(card));
export const sortBadugi = (cards) => [...cards].sort((a, b) => lowValue(b) - lowValue(a) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));

// 数もマークも重ならない、いちばん強い札の組（枚数が多く、大きい札から比べて小さい組）
export function bestBadugi(cards) {
    let best = null;
    for (let mask = 1; mask < 1 << cards.length; mask++) {
        const set = cards.filter((_, i) => mask & (1 << i));
        if (new Set(set.map(suitOf)).size !== set.length || new Set(set.map(c => c[0])).size !== set.length) continue;
        const values = set.map(lowValue).sort((a, b) => b - a);
        let score = set.length;
        for (let i = 0; i < BADUGI_HAND; i++) score = score * 15 + (i < values.length ? 14 - values[i] : 0);
        if (!best || score > best.score) best = { cards: set, values, score };
    }
    return best;
}

function evaluateBadugi(cards) {
    const { values, score } = bestBadugi(cards);
    const name = values.length === BADUGI_HAND ? 'バドゥーギ' : `${values.length}枚の手`;
    const text = values.map(v => (v === 1 ? 'A' : rankText(v))).join('-');
    return { category: values.length - 1, name, tiebreak: values, score, label: `${name}（${text}）` };
}

// 正規化した回数（10・20・30のどれか。知らない値は10）
export const normalizeHands = (value) => (HAND_COUNTS.includes(Number(value)) ? Number(value) : HAND_COUNTS[0]);

// ---- 役 ----

export const HAND_NAMES = ['ハイカード', 'ワンペア', 'ツーペア', 'スリーカード', 'ストレート', 'フラッシュ', 'フルハウス', 'フォーカード', 'ストレートフラッシュ', 'ロイヤルフラッシュ', 'ファイブカード'];
const RANK_TEXT = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const rankText = (value) => RANK_TEXT[value] ?? String(value);

// 5枚の役を調べる。score が大きいほど強く、同じなら同点。category：0（ハイカード）〜9（ロイヤルフラッシュ）・10（ファイブカード。ワイルドがあるときだけ）
export function evaluate(cards, wild = 'none') {
    if (wild === 'badugi') {
        if (cards.length !== BADUGI_HAND) throw new Error('手札は4枚です');
        return evaluateBadugi(cards);
    }
    if (cards.length !== HAND_SIZE) throw new Error('手札は5枚です');
    if (wild === 'low') return evaluateLow(cards);
    const naturals = wild === 'none' ? cards : cards.filter(c => !isWild(c, wild));
    return naturals.length === cards.length ? evaluateNatural(cards) : evaluateWild(naturals, HAND_SIZE - naturals.length);
}

function result(category, tiebreak) {
    let score = category;
    for (let i = 0; i < 5; i++) score = score * 15 + (tiebreak[i] ?? 0);
    return { category, name: HAND_NAMES[category], tiebreak, score, label: handLabel(category, tiebreak) };
}

// 弱い手が勝つ（2-7）：役の調べ方は同じで、score の向きを逆にする（大きいほど勝つ）。A-2-3-4-5 はストレートにしない
function evaluateLow(cards) {
    let ev = evaluateNatural(cards);
    if ((ev.category === 4 || ev.category === 8) && ev.tiebreak[0] === 5) {
        ev = result(ev.category === 8 ? 5 : 0, cards.map(rankValue).sort((a, b) => b - a));
    }
    const label = ev.category === 0 ? `${ev.name}（${ev.tiebreak.map(rankText).join('-')}）` : ev.label;
    return { ...ev, score: -ev.score, label };
}

// naturals がすべて入る、いちばん強いストレートの最高の数字（作れなければ 0）。A-2-3-4-5 は 5
function straightWith(values) {
    if (new Set(values).size !== values.length) return 0;
    for (let high = 14; high >= 5; high--) {
        if (values.every(v => (v <= high && v > high - 5) || (high === 5 && v === 14))) return high;
    }
    return 0;
}

// ワイルドが wilds 枚あるときの、いちばん強い役。強い役から順に、作れるかを調べる
function evaluateWild(naturals, wilds) {
    const values = naturals.map(rankValue).sort((a, b) => b - a);
    const counts = new Map();
    values.forEach(v => counts.set(v, (counts.get(v) ?? 0) + 1));
    if (counts.size <= 1) return result(10, [values[0] ?? 14]);
    const flush = naturals.every(c => suitOf(c) === suitOf(naturals[0]));
    const straightHigh = straightWith(values);
    if (straightHigh && flush) return result(straightHigh === 14 ? 9 : 8, [straightHigh]);
    // ワイルドを足して n 枚にできる、いちばん大きい数字
    const reach = (n) => [...counts.keys()].find(v => counts.get(v) + wilds >= n);
    const others = (rank) => values.filter(v => v !== rank);
    const four = reach(4);
    if (four !== undefined) {
        const spare = wilds - Math.max(0, 4 - counts.get(four));
        return result(7, [four, spare > 0 ? (four === 14 ? 13 : 14) : others(four)[0]]);
    }
    if (wilds === 1 && counts.size === 2) return result(6, [...counts.keys()]);
    if (flush) {
        const filled = [...values];
        for (let v = 14; filled.length < HAND_SIZE; v--) if (!filled.includes(v)) filled.push(v);
        return result(5, filled.sort((a, b) => b - a));
    }
    if (straightHigh) return result(4, [straightHigh]);
    const three = reach(3);
    if (three !== undefined) return result(3, [three, ...others(three)]);
    return result(1, [values[0], ...others(values[0])]);
}

function evaluateNatural(cards) {
    const values = cards.map(rankValue).sort((a, b) => b - a);
    const flush = cards.every(c => suitOf(c) === suitOf(cards[0]));
    const counts = new Map();
    values.forEach(v => counts.set(v, (counts.get(v) ?? 0) + 1));
    // 枚数の多い順、同じなら数字の大きい順
    const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    let straightHigh = 0;
    if (counts.size === 5) {
        if (values[0] - values[4] === 4) straightHigh = values[0];
        else if (values.join() === '14,5,4,3,2') straightHigh = 5; // A-2-3-4-5
    }
    let category;
    let tiebreak;
    if (straightHigh && flush) {
        category = straightHigh === 14 ? 9 : 8;
        tiebreak = [straightHigh];
    } else if (groups[0][1] === 4) {
        category = 7;
        tiebreak = groups.map(g => g[0]);
    } else if (groups[0][1] === 3 && groups[1][1] === 2) {
        category = 6;
        tiebreak = groups.map(g => g[0]);
    } else if (flush) {
        category = 5;
        tiebreak = values;
    } else if (straightHigh) {
        category = 4;
        tiebreak = [straightHigh];
    } else if (groups[0][1] === 3) {
        category = 3;
        tiebreak = groups.map(g => g[0]);
    } else if (groups[0][1] === 2 && groups[1][1] === 2) {
        category = 2;
        tiebreak = groups.map(g => g[0]);
    } else if (groups[0][1] === 2) {
        category = 1;
        tiebreak = groups.map(g => g[0]);
    } else {
        category = 0;
        tiebreak = values;
    }
    return result(category, tiebreak);
}

// 役の名前に、決め手の数字を添える（例：ツーペア（K と 9））
function handLabel(category, tiebreak) {
    const name = HAND_NAMES[category];
    const [a, b] = tiebreak.map(rankText);
    switch (category) {
    case 0: return `${name}（${a}）`;
    case 1: case 3: case 7: case 10: return `${name}（${a}）`;
    case 2: case 6: return `${name}（${a} と ${b}）`;
    case 4: case 8: return `${name}（${a}まで）`;
    case 5: return `${name}（${a}）`;
    default: return name;
    }
}

export const cardText = (card) => `${{ S: '♠', H: '♥', D: '♦', C: '♣' }[suitOf(card)]}${card[0] === 'T' ? '10' : card[0]}`;

// 出した額（total）から、メインポットとサイドポットに分ける。players：{ total, inHand } の並び
// 戻り値：[{ amount, eligible: [席の番号] }]（上のポットほど、出した額の大きい人だけが取れる）
export function splitPots(players) {
    const contenders = players.filter(p => p.inHand);
    const levels = [...new Set(contenders.map(p => p.total))].sort((a, b) => a - b);
    const pots = [];
    let previous = 0;
    for (const level of levels) {
        const amount = players.reduce((sum, p) => sum + Math.max(0, Math.min(p.total, level) - previous), 0);
        pots.push({ amount, eligible: contenders.filter(p => p.total >= level).map(p => p.id) });
        previous = level;
    }
    // 降りた人が、残った人の誰よりも多く出していたときの余り（ふつうは起きない）は、いちばん上のポットへ
    const rest = players.reduce((sum, p) => sum + Math.max(0, p.total - previous), 0);
    if (rest > 0 && pots.length > 0) pots.at(-1).amount += rest;
    return pots;
}

// ショーダウンの結果を、勝ち取った分と、返す分に分ける（表示用。チップの動きは payouts のまま）
// 返す分は、いちばん多く出した人の、2番目に多い人を超えた分。受ける人がいないので、勝ちに数えない
export function splitResult({ pots, payouts }, players) {
    const [top, second] = [...players].sort((a, b) => b.total - a.total);
    const extra = top.total - (second?.total ?? 0);
    const last = pots.at(-1);
    const refunded = pots.length > 1 && extra > 0
        && last.amount === extra && last.winners.length === 1 && last.winners[0] === top.id;
    const refund = refunded ? { seat: top.id, amount: extra } : null;
    const taken = refunded ? pots.slice(0, -1) : pots;
    const won = { ...payouts };
    if (refund) won[refund.seat] -= refund.amount;
    return { pots: taken, refund, winners: [...new Set(taken.flatMap(pot => pot.winners))], won };
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, hands, wild, lowball, badugi, level }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, hands: normalizeHands(options.hands), wild: normalizeWild(options.wild) };
        if (options.badugi === true) {
            this.options.badugi = true;
            this.options.wild = 'none';
        } else if (options.lowball === true) {
            this.options.lowball = true;
            this.options.wild = 'none';
        }
        if (options.level !== undefined) this.options.level = String(options.level); // CPU の強さ（オンライン対戦で、部屋の設定を残す）
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            chips: START_CHIPS, hand: [],
            inHand: false,       // このハンドで、配られて、まだ降りていない
            allIn: false, street: 0, total: 0, acted: false, drew: null,
            status: 'play',      // play：チップがある / out：チップが尽きた
            outAt: null          // 尽きたハンドの番号
        }));
        this.phase = 'bet1';     // bet1：1回目のベット / draw：札の交換 / bet2：2回目のベット / end：終わり
        this.handNo = 0;
        this.dealer = null;
        this.deck = [];
        this.turn = null;
        this.current = 0;        // いまのベットの額（このラウンドに、全員が出す額）
        this.raises = 0;
        this.unit = BET_UNITS[0];
        this.drawQueue = [];
        this.draws = 0;          // このハンドで始まった交換の回数
        this.muck = [];          // バドゥーギで、交換で捨てた札
        this.lastHand = null;    // 直前のハンドの結果（全員に見せてよい分だけ）
        this.winners = [];
        this.result = null;      // 終わったら { standings: [{ seat, rank, chips }] }
        // 席ごとの打ち方の記録（全員に見えることだけ：賭けで動いた回数・上げた回数・交換した回数・1枚も替えなかった回数・上げて見せ合いで開いた手）
        // 保存の形には入れない（操作の記録から再現するときに、同じ値になる）。ビューにも入れず、CPU の読みだけが使う
        this.habits = players.map(() => ({ turns: 0, raises: 0, draws: 0, pats: 0, betHand: 0, shown: [] }));
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.startHand();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    pot() {
        return this.players.reduce((sum, p) => sum + p.total, 0);
    }

    // seat の人が今できること（手番でなければ何もない）
    legalFor(seat) {
        const none = { fold: false, check: false, call: null, bet: null, raise: null, draw: null };
        if (this.phase === 'end' || seat !== this.turn) return none;
        const p = this.players[seat];
        if (this.phase === 'draw') return { ...none, draw: maxDraw(p.hand) };
        const owed = this.current - p.street;
        return {
            fold: owed > 0,
            check: owed === 0,
            call: owed > 0 ? Math.min(owed, p.chips) : null,
            bet: this.current === 0 && p.chips >= this.unit ? this.unit : null,
            // レイズは、単位の分まで出せるときだけ。出す額（raise）と、レイズしたあとのベットの額（raiseTo）
            raise: this.current > 0 && this.raises < MAX_RAISES && p.chips >= owed + this.unit ? owed + this.unit : null,
            draw: null
        };
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const isDraw = command.type === 'draw';
        if (isDraw !== (this.phase === 'draw')) return this.fail(isDraw ? '今は札を替える番ではありません' : '今は札を替える番です');
        const handler = { fold: this.fold, check: this.check, call: this.call, bet: this.bet, raise: this.raise, draw: this.draw }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        const habit = this.habits[playerId];
        if (isDraw) {
            habit.draws++;
            if (!command.cards?.length) habit.pats++;
        } else {
            habit.turns++;
            if (command.type === 'bet' || command.type === 'raise') {
                habit.raises++;
                habit.betHand = this.handNo;
            }
        }
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // ---- ベットの操作 ----

    fold(seat) {
        const p = this.players[seat];
        if (!this.legalFor(seat).fold) return this.fail('チェックできるときは降りられません');
        p.inHand = false;
        this.emit({ type: 'fold', seat });
        this.log(`${p.name}：フォールド`);
        this.afterAction(seat);
        return true;
    }

    check(seat) {
        const p = this.players[seat];
        if (!this.legalFor(seat).check) return this.fail('ベットされているので、チェックできません');
        p.acted = true;
        this.emit({ type: 'check', seat });
        this.log(`${p.name}：チェック`);
        this.afterAction(seat);
        return true;
    }

    call(seat) {
        const p = this.players[seat];
        const amount = this.legalFor(seat).call;
        if (amount === null) return this.fail('コールするベットがありません');
        this.pay(p, amount);
        p.acted = true;
        this.emit({ type: 'call', seat, amount, allIn: p.allIn });
        this.log(`${p.name}：コール${amount}${p.allIn ? '（オールイン）' : ''}`);
        this.afterAction(seat);
        return true;
    }

    bet(seat) {
        const p = this.players[seat];
        const amount = this.legalFor(seat).bet;
        if (amount === null) return this.fail(this.current > 0 ? 'すでにベットされています' : 'チップが足りないので、ベットできません');
        this.pay(p, amount);
        this.current = amount;
        this.raises = 0;
        this.reopen(seat);
        this.emit({ type: 'bet', seat, amount, to: this.current, allIn: p.allIn });
        this.log(`${p.name}：ベット${amount}${p.allIn ? '（オールイン）' : ''}`);
        this.afterAction(seat);
        return true;
    }

    raise(seat) {
        const p = this.players[seat];
        const amount = this.legalFor(seat).raise;
        if (amount === null) {
            return this.fail(this.current === 0 ? 'ベットされていないので、レイズできません' : this.raises >= MAX_RAISES ? `レイズは${MAX_RAISES}回までです` : 'チップが足りないので、レイズできません');
        }
        this.pay(p, amount);
        this.current += this.unit;
        this.raises++;
        this.reopen(seat);
        this.emit({ type: 'raise', seat, amount, to: this.current, allIn: p.allIn });
        this.log(`${p.name}：レイズ（${this.current}まで）${p.allIn ? '（オールイン）' : ''}`);
        this.afterAction(seat);
        return true;
    }

    // { type: 'draw', cards }：捨てる札を選んで、同じ枚数を引く（0枚でもよい）
    draw(seat, { cards }) {
        const p = this.players[seat];
        if (!Array.isArray(cards) || cards.some(c => !isCard(c))) return this.fail('捨てる札が正しくありません');
        if (new Set(cards).size !== cards.length || cards.some(c => !p.hand.includes(c))) return this.fail('持っていない札です');
        const limit = maxDraw(p.hand);
        if (cards.length > limit) return this.fail(`替えられるのは${limit}枚までです`);
        // バドゥーギは交換が多いので、山札が足りなければ捨て札を混ぜて足す（今捨てる札は混ぜない）
        if (this.options.badugi && this.deck.length < cards.length) {
            this.deck.push(...shuffle(this.muck, this.random));
            this.muck = [];
            this.log('捨て札を混ぜて、山札に足した');
        }
        const drawn = this.deck.splice(0, cards.length);
        if (this.options.badugi) this.muck.push(...cards);
        p.hand = this.sort([...p.hand.filter(c => !cards.includes(c)), ...drawn]);
        p.drew = cards.length;
        this.drawQueue.shift();
        this.emit({ type: 'draw', seat, count: cards.length, drawn });
        this.log(cards.length === 0 ? `${p.name}：そのまま` : `${p.name}：${cards.length}枚交換`);
        this.nextDraw();
        return true;
    }

    // ---- 進行 ----

    // 親の左隣から順に、席の番号を並べる
    fromLeftOfDealer() {
        const n = this.players.length;
        return Array.from({ length: n }, (_, i) => (this.dealer + 1 + i) % n);
    }

    startHand() {
        const alive = this.players.filter(p => p.status === 'play');
        this.handNo++;
        this.phase = 'bet1';
        this.turn = null;
        this.current = 0;
        this.raises = 0;
        this.unit = BET_UNITS[0];
        this.draws = 0;
        this.muck = [];
        this.dealer = this.dealer === null
            ? alive[Math.floor(this.random() * alive.length)].id
            : this.fromLeftOfDealer().map(i => this.players[i]).find(p => p.status === 'play').id;
        this.players.forEach(p => {
            Object.assign(p, { hand: [], inHand: p.status === 'play', allIn: false, street: 0, total: 0, acted: false, drew: null });
        });
        this.deck = shuffle(deckFor(this.options.wild), this.random);
        const seats = this.fromLeftOfDealer().filter(i => this.players[i].inHand);
        for (let k = 0; k < handSize(this.options); k++) seats.forEach(i => this.players[i].hand.push(this.deck.shift()));
        seats.forEach(i => { this.players[i].hand = this.sort(this.players[i].hand); });
        const antes = {};
        seats.forEach(i => {
            const p = this.players[i];
            const amount = Math.min(ANTE, p.chips);
            p.chips -= amount;
            p.total += amount;
            if (p.chips === 0) p.allIn = true;
            antes[i] = amount;
        });
        this.lastError = null;
        this.emit({ type: 'deal', no: this.handNo, dealer: this.dealer, antes });
        this.log(`第${this.handNo}ハンド：親は${this.players[this.dealer].name}（アンテ${ANTE}）`);
        this.startBetting(1);
    }

    // round：1（1回目）か2（2回目）。動ける人が2人に満たなければ、ベットは飛ばす
    startBetting(round) {
        this.phase = round === 1 ? 'bet1' : 'bet2';
        // バドゥーギは、2回の交換が終わるまでが小さい単位
        this.unit = BET_UNITS[this.options.badugi ? Number(this.draws >= 2) : round - 1];
        this.current = 0;
        this.raises = 0;
        this.players.forEach(p => { p.street = 0; p.acted = false; });
        const able = this.players.filter(p => p.inHand && p.chips > 0);
        if (able.length < 2) return this.endBetting();
        this.turn = this.fromLeftOfDealer().find(i => this.players[i].inHand && this.players[i].chips > 0);
    }

    // ベット・レイズのあと：ほかの人は、もう一度応える番になる
    reopen(seat) {
        this.players.forEach(p => { p.acted = p.id === seat; });
    }

    pay(p, amount) {
        const paid = Math.min(amount, p.chips);
        p.chips -= paid;
        p.street += paid;
        p.total += paid;
        if (p.chips === 0) p.allIn = true;
    }

    afterAction(seat) {
        if (this.players.filter(p => p.inHand).length === 1) return this.finishUncontested();
        const n = this.players.length;
        for (let k = 1; k <= n; k++) {
            const i = (seat + k) % n;
            const p = this.players[i];
            if (p.inHand && p.chips > 0 && (!p.acted || p.street < this.current)) {
                this.turn = i;
                return;
            }
        }
        this.endBetting();
    }

    endBetting() {
        if (this.players.filter(p => p.inHand).length === 1) return this.finishUncontested();
        if (this.phase === 'bet1' || (this.options.badugi && this.draws < BADUGI_DRAWS)) return this.startDraw();
        this.showdown();
    }

    startDraw() {
        this.phase = 'draw';
        this.draws++;
        this.players.forEach(p => { p.drew = null; });
        this.drawQueue = this.fromLeftOfDealer().filter(i => this.players[i].inHand);
        this.turn = this.drawQueue[0];
    }

    nextDraw() {
        if (this.drawQueue.length > 0) {
            this.turn = this.drawQueue[0];
            return;
        }
        this.startBetting(2);
    }

    // みんなが降りて、1人だけ残った：札は開かずに、ポットを取る
    finishUncontested() {
        const winner = this.players.find(p => p.inHand);
        const amount = this.pot();
        winner.chips += amount;
        this.turn = null;
        this.emit({ type: 'win', seat: winner.id, amount });
        this.log(`${winner.name}：ほかの全員が降りて、${amount}枚を取る`);
        this.lastHand = { no: this.handNo, kind: 'win', winners: [winner.id], payouts: { [winner.id]: amount }, shown: [] };
        this.finishHand();
    }

    showdown() {
        const contenders = this.players.filter(p => p.inHand);
        const evals = new Map(contenders.map(p => [p.id, evaluate(p.hand, ruleKey(this.options))]));
        const pots = splitPots(this.players);
        const payouts = {};
        const potResults = pots.map(pot => {
            const best = Math.max(...pot.eligible.map(i => evals.get(i).score));
            const winners = pot.eligible.filter(i => evals.get(i).score === best);
            const share = Math.floor(pot.amount / winners.length);
            let rest = pot.amount - share * winners.length;
            // 余りは、親の左隣に近い人から1枚ずつ
            const near = this.fromLeftOfDealer().filter(i => winners.includes(i));
            near.forEach(i => {
                const extra = rest > 0 ? 1 : 0;
                rest -= extra;
                payouts[i] = (payouts[i] ?? 0) + share + extra;
            });
            return { amount: pot.amount, winners };
        });
        Object.entries(payouts).forEach(([i, amount]) => { this.players[i].chips += amount; });
        this.turn = null;
        const shown = contenders.map(p => ({ seat: p.id, hand: [...p.hand], category: evals.get(p.id).category, name: evals.get(p.id).name, label: evals.get(p.id).label }));
        const winners = [...new Set(potResults.flatMap(r => r.winners))];
        // このハンドで上げた人が開いた手を覚える
        contenders.filter(p => this.habits[p.id].betHand === this.handNo).forEach(p => this.habits[p.id].shown.push([...p.hand]));
        this.emit({ type: 'showdown', shown, pots: potResults, payouts });
        shown.forEach(s => this.log(`${this.players[s.seat].name}：${s.hand.map(cardText).join(' ')}（${s.label}）`));
        Object.entries(payouts).forEach(([i, amount]) => this.log(`${this.players[i].name}：${amount}枚を取る`));
        const split = splitResult({ pots: potResults, payouts }, this.players);
        this.lastHand = { no: this.handNo, kind: 'showdown', winners, payouts, pots: split.pots, refund: split.refund, shown: shown.map(s => ({ seat: s.seat, hand: s.hand, label: s.label })) };
        this.finishHand();
    }

    // ハンドの終わり：チップが尽きた人を外し、次のハンドか終わりへ
    finishHand() {
        this.players.forEach(p => {
            if (p.status === 'play' && p.chips === 0) {
                p.status = 'out';
                p.outAt = this.handNo;
                this.emit({ type: 'out', seat: p.id });
                this.log(`${p.name}：チップがなくなった`);
            }
        });
        const alive = this.players.filter(p => p.status === 'play');
        if (this.handNo >= this.options.hands || alive.length <= 1) return this.endGame();
        this.startHand();
    }

    endGame() {
        this.phase = 'end';
        this.turn = null;
        this.players.forEach(p => { p.inHand = false; });
        const ranking = this.ranking();
        this.winners = ranking.filter(r => r.rank === 1).map(r => r.seat);
        this.result = { standings: ranking };
        this.emit({ type: 'end', ranking });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
    }

    // 順位（[{ seat, rank, chips }]、上から）。チップの多い順。同じなら、あとまで残った人が上。それも同じなら同順位
    ranking() {
        const key = (p) => [p.chips, p.outAt === null ? Infinity : p.outAt];
        const better = (a, b) => {
            const [ac, ao] = key(a);
            const [bc, bo] = key(b);
            return ac > bc || (ac === bc && ao > bo);
        };
        return this.players
            .map(p => ({ seat: p.id, chips: p.chips, rank: 1 + this.players.filter(q => better(q, p)).length }))
            .sort((a, b) => a.rank - b.rank || a.seat - b.seat);
    }

    // ---- 道具 ----

    sort(cards) {
        return this.options.badugi ? sortBadugi(cards) : sortCards(cards);
    }

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            turn: this.turn,
            handNo: this.handNo,
            handTotal: this.options.hands,
            dealer: this.dealer,
            pot: this.pot(),
            current: this.current,
            unit: this.unit,
            raises: this.raises,
            rules: { ante: ANTE, units: BET_UNITS, maxRaises: MAX_RAISES, startChips: START_CHIPS, wild: this.options.wild, ...(this.options.lowball ? { lowball: true } : {}), ...(this.options.badugi ? { badugi: true } : {}) },
            ...(this.options.badugi ? { draws: this.draws } : {}),
            lastHand: this.lastHand ? structuredClone(this.lastHand) : null,
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, chips: p.chips, count: p.hand.length,
                inHand: p.inHand, allIn: p.allIn, street: p.street, total: p.total, acted: p.acted, drew: p.drew, status: p.status
            }))
        };
    }

    // hands は、その時点の全員の手札（ビューを作るときに、本人の分だけを残す）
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
