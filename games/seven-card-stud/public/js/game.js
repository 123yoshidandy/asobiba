/**
 * 7カードスタッド（固定リミット）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'7D'・'TH'・'KC'）。T は10。スートは S♠・H♥・D♦・C♣。ジョーカーはなし
 * 席は時計回りに 0→1→2→…。「親」の左隣から順に配る
 *
 * ルール
 * - 2〜5人。全員が同じチップ（1000枚）から始め、決めた回数（10・20・30回）のハンドを行う。1人以外のチップが尽きたら、そこで終わり
 * - ハンドの流れ：アンテ → 3rd（伏せ2枚＋表1枚）→ ベット → 4th・5th・6th（表1枚ずつ）→ ベット → 7th（伏せ1枚）→ 最後のベット → ショーダウン
 *   札は1人7枚。7枚のうち、いちばん強い5枚で役を作る
 * - アンテ：全員が5枚を出す（足りなければ、あるだけ出して「オールイン」）
 * - ブリング・イン：3rd の最初のベットは、表の札がいちばん低い人が、強制で10枚を出す（同じ数字ならスートの弱い順：クラブ・ダイヤ・ハート・スペード。A は高い）
 *   そのあとは、左隣から順に、フォールド・コール（10を出す）・ベット（小さい額の20まで上げる）。ブリング・インの人は、最後にもう一度順番が回ってくる
 * - 4th〜7th の最初に動く人：表の札の組み合わせがいちばん強い人（ペア・スリーカードなどだけで比べる。ストレート・フラッシュは見ない）。同じなら親の左隣に近い人
 * - ベット（固定額）：3rd・4th は20枚、5th〜7th は40枚の単位。誰もベットしていなければ、チェック（何も出さず見送る）かベット。
 *   ベットされたら、コール（同額を出す）・レイズ（単位の分だけ上げる）・フォールド（降りる）。レイズは、1回のベットに3回まで
 * - ショーダウン：残った人が7枚を見せ、いちばん強い役の人がポットを取る。同点なら、ポットを分ける
 *   フォールドした人の伏せ札は、開かない。みんなが降りて1人だけ残ったときも、その人の伏せ札は開かない（表の札は、配ったときから見えている）
 * - 役（強い順）：ロイヤルフラッシュ・ストレートフラッシュ・フォーカード・フルハウス・フラッシュ・ストレート・スリーカード・ツーペア・ワンペア・ハイカード
 *   ストレートは A-2-3-4-5 も認める（5が最高）。スートに強弱はない（ブリング・インを決めるときだけ使う）
 *
 * ラズ（options.razz。既定はなし）：弱い手が勝つ。A はいちばん低い札。ストレート・フラッシュは数えない（いちばん強い手は 5-4-3-2-A）
 * - ブリング・インは、表の札がいちばん高い人（K がいちばん高い。同じ数字ならスペード・ハート・ダイヤ・クラブの順に高い）
 * - 4th 以降は、表の札がいちばん弱い（ラズとして良い）人から動く。8 以下という条件は付けない
 *
 * 公式のルールが1つに決まっていないので、次のように決めた
 * - オールインしたとき、本人が出した分までのポット（サイドポット）に分ける。オールインの人にも札は配り、ショーダウンに加わる
 * - チップが足りないときは、あるだけでコール（オールイン）できる。ベット・レイズは、単位の分が足りなければできない（チェック・コールだけ）
 * - ブリング・インと、4th 以降の最初に動く人は、チップの残っている人から選ぶ（オールインの人は動けない）。動ける人が2人に満たなければ、ベットは飛ばして札だけ配る
 * - 3rd のブリング・インから上げるのは「ベット」。額は単位（20）まで。ブリング・インの人が自分の番でベットするときは、差額の10枚
 * - 4th で表のペアが見えていても、大きい額で賭けることはしない（4th までは小さい額）
 * - 降りるのは、コールが要るときだけ（チェックできるときは降りられない）
 * - ポットを分けて1枚余ったときは、親の左隣に近い人から1枚ずつ渡す
 * - 最後の順位は、チップの多い順。同じ数なら同順位。途中でチップが尽きた人は、あとまで残った人ほど上
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const START_CHIPS = 1000;
export const ANTE = 5;
export const BRING_IN = 10;
export const BET_UNITS = [20, 40];   // 3rd・4th／5th〜7th のベットの単位
export const MAX_RAISES = 3;
export const HAND_SIZE = 5;
export const CARDS_EACH = 7;
export const FIRST_STREET = 3;
export const LAST_STREET = 7;
export const HAND_COUNTS = [10, 20, 30];
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const MAX_LOGS = 200;
const MAX_EVENTS = 40;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { fold: [], check: [], call: [], bet: [], raise: [] };

export const suitOf = (card) => card[1];
const RANK_VALUE = Object.fromEntries(RANKS.map((r, i) => [r, i + 2]));
const SUIT_INDEX = Object.fromEntries(SUITS.map((s, i) => [s, i]));
export const rankValue = (card) => RANK_VALUE[card[0]]; // 2〜14（A は14）
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const isCard = (card) => typeof card === 'string' && DECK.includes(card);

// そのストリート（3〜7）のベットの単位。3rd・4th は小さい額、5th 以降は大きい額
export const unitOf = (street) => BET_UNITS[street <= 4 ? 0 : 1];
export const STREET_NAMES = { 3: '3rd', 4: '4th', 5: '5th', 6: '6th', 7: '7th' };

// 正規化した回数（10・20・30のどれか。知らない値は10）
export const normalizeHands = (value) => (HAND_COUNTS.includes(Number(value)) ? Number(value) : HAND_COUNTS[0]);

// ---- 役 ----

export const HAND_NAMES = ['ハイカード', 'ワンペア', 'ツーペア', 'スリーカード', 'ストレート', 'フラッシュ', 'フルハウス', 'フォーカード', 'ストレートフラッシュ', 'ロイヤルフラッシュ'];
const RANK_TEXT = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const rankText = (value) => RANK_TEXT[value] ?? String(value);

const scoreOf = (category, tiebreak) => {
    let score = category;
    for (let i = 0; i < 5; i++) score = score * 15 + (tiebreak[i] ?? 0);
    return score;
};

// 5枚の役を調べる。score が大きいほど強く、同じなら同点。category：0（ハイカード）〜9（ロイヤルフラッシュ）
export function evaluate(cards) {
    if (cards.length !== HAND_SIZE) throw new Error('手札は5枚です');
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
    return { category, name: HAND_NAMES[category], tiebreak, score: scoreOf(category, tiebreak), label: handLabel(category, tiebreak) };
}

// 役の名前に、決め手の数字を添える（例：ツーペア（K と 9））
function handLabel(category, tiebreak) {
    const name = HAND_NAMES[category];
    const [a, b] = tiebreak.map(rankText);
    switch (category) {
    case 0: return `${name}（${a}）`;
    case 1: case 3: case 7: return `${name}（${a}）`;
    case 2: case 6: return `${name}（${a} と ${b}）`;
    case 4: case 8: return `${name}（${a}まで）`;
    case 5: return `${name}（${a}）`;
    default: return name;
    }
}

// ビットの並び（rank の位置に立てた印）から、いちばん高いストレートの最高の数字（なければ0）。A は 14 と 1 の両方に使える
function straightHighOf(mask) {
    const bits = mask & (1 << 14) ? mask | 2 : mask;
    for (let high = 14; high >= 5; high--) {
        const window = 31 << (high - 4);
        if ((bits & window) === window) return high;
    }
    return 0;
}

// 1〜7枚の手の、いちばん強い役を速く調べる（evaluate と同じ category・tiebreak・score。5枚未満は、ペアなどだけ）
export function evaluateBest(cards) {
    const counts = new Array(15).fill(0);
    const suitCount = [0, 0, 0, 0];
    const suitMask = [0, 0, 0, 0];
    let mask = 0;
    for (const card of cards) {
        const v = RANK_VALUE[card[0]];
        const s = SUIT_INDEX[card[1]];
        counts[v]++;
        suitCount[s]++;
        suitMask[s] |= 1 << v;
        mask |= 1 << v;
    }
    const flushSuit = suitCount.findIndex(n => n >= 5);
    let category = -1;
    let tiebreak = [];
    // 大きい数字から、条件に合う数字を集める
    const ranksWhere = (test) => {
        const found = [];
        for (let v = 14; v >= 2; v--) if (test(v)) found.push(v);
        return found;
    };
    const kickers = (exclude, count) => ranksWhere(v => counts[v] > 0 && !exclude.includes(v)).slice(0, count);

    if (flushSuit >= 0) {
        const high = straightHighOf(suitMask[flushSuit]);
        if (high) {
            category = high === 14 ? 9 : 8;
            tiebreak = [high];
        }
    }
    const quads = ranksWhere(v => counts[v] === 4);
    const trips = ranksWhere(v => counts[v] >= 3);
    const pairs = ranksWhere(v => counts[v] >= 2);
    if (category < 0 && quads.length > 0) {
        category = 7;
        tiebreak = [quads[0], ...kickers([quads[0]], 1)];
    } else if (category < 0 && trips.length > 0 && pairs.some(v => v !== trips[0])) {
        category = 6;
        tiebreak = [trips[0], pairs.find(v => v !== trips[0])];
    } else if (category < 0 && flushSuit >= 0) {
        category = 5;
        tiebreak = ranksWhere(v => suitMask[flushSuit] & (1 << v)).slice(0, 5);
    } else if (category < 0 && straightHighOf(mask)) {
        category = 4;
        tiebreak = [straightHighOf(mask)];
    } else if (category < 0 && trips.length > 0) {
        category = 3;
        tiebreak = [trips[0], ...kickers([trips[0]], 2)];
    } else if (category < 0 && pairs.length >= 2) {
        category = 2;
        tiebreak = [pairs[0], pairs[1], ...kickers([pairs[0], pairs[1]], 1)];
    } else if (category < 0 && pairs.length === 1) {
        category = 1;
        tiebreak = [pairs[0], ...kickers([pairs[0]], 3)];
    } else if (category < 0) {
        category = 0;
        tiebreak = kickers([], 5);
    }
    return { category, name: HAND_NAMES[category], tiebreak, score: scoreOf(category, tiebreak), label: handLabel(category, tiebreak) };
}

// 5〜7枚から、いちばん強い5枚を選ぶ（見せるときの強調に使う）。razz はいちばん低い5枚。戻り値：{ cards: 5枚（元の並びのまま）, ev }
export function bestFive(cards, razz = false) {
    if (cards.length < HAND_SIZE) throw new Error('5枚以上が必要です');
    let best = null;
    const pick = (start, chosen) => {
        if (chosen.length === HAND_SIZE) {
            const hand = chosen.map(i => cards[i]);
            const ev = razz ? evaluateLow(hand) : evaluate(hand);
            if (!best || ev.score > best.ev.score) best = { cards: hand, ev };
            return;
        }
        for (let i = start; i < cards.length; i++) pick(i + 1, [...chosen, i]);
    };
    pick(0, []);
    return best;
}

export const cardText = (card) => `${{ S: '♠', H: '♥', D: '♦', C: '♣' }[suitOf(card)]}${card[0] === 'T' ? '10' : card[0]}`;

// ---- 表の札 ----

// ---- ラズ（ローボール。A は1）----

const LOW_BASE = 15 ** 6;
export const lowValue = (card) => (card[0] === 'A' ? 1 : RANK_VALUE[card[0]]);
export const lowText = (value) => (value === 1 ? 'A' : rankText(value));
// 組の形：0 ペアなし／1 ワンペア／2 ツーペア／3 スリーカード／6 フルハウス／7 フォーカード（HAND_NAMES の番号に合わせる）
const lowCategory = (top, second) => (top === 4 ? 7 : top === 3 ? (second >= 2 ? 6 : 3) : top === 2 ? (second === 2 ? 2 : 1) : 0);

// 1〜7枚の手の、いちばん良いローの役。5枚より多ければ、5枚を選ぶ。score が大きいほど良い（低い）
// 戻り値：{ category, name, tiebreak, score, label }
export function evaluateLow(cards) {
    const have = new Array(14).fill(0);
    for (const card of cards) have[lowValue(card)]++;
    const size = Math.min(HAND_SIZE, cards.length);
    // まず違う数字を低い順に、足りなければ2枚目、次に3枚目…を低い数字から足す（ペアはツーペアより、ツーペアはスリーカードより良い）
    const used = new Array(14).fill(0);
    let n = 0;
    for (let round = 1; round <= 4 && n < size; round++) {
        for (let v = 1; v <= 13 && n < size; v++) {
            if (have[v] >= round) {
                used[v]++;
                n++;
            }
        }
    }
    const groups = [];
    for (let v = 13; v >= 1; v--) if (used[v]) groups.push([v, used[v]]);
    groups.sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const category = lowCategory(groups[0]?.[1] ?? 1, groups[1]?.[1] ?? 0);
    const tiebreak = groups.map(x => x[0]);
    let value = category;
    for (let i = 0; i < 5; i++) value = value * 15 + (tiebreak[i] ?? 0);
    const first = lowText(tiebreak[0]);
    const name = category === 0 ? `${first}ロー` : HAND_NAMES[category];
    const label = category === 0 ? `${name}（${tiebreak.map(lowText).join('-')}）` : `${name}（${first}）`;
    return { category, name, tiebreak, score: LOW_BASE - value, label };
}

// その決まりでの、手の評価
export const evaluatorFor = (razz) => (razz ? evaluateLow : evaluateBest);

// ラズの表の札の強さ（大きいほど、良い＝低い）。4th 以降は、いちばん大きい人から動く
export function upLowScore(cards) {
    const counts = new Map();
    cards.forEach(c => counts.set(lowValue(c), (counts.get(lowValue(c)) ?? 0) + 1));
    const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    let value = lowCategory(groups[0][1], groups[1]?.[1] ?? 0);
    for (let i = 0; i < 4; i++) value = value * 15 + (groups[i]?.[0] ?? 0);
    return LOW_BASE - value;
}

// ラズのブリング・インを決める札の高さ（大きいほど高い）。同じ数字ならスペード・ハート・ダイヤ・クラブの順
export const razzBringInKey = (card) => lowValue(card) * 4 + ['C', 'D', 'H', 'S'].indexOf(suitOf(card));

// 表の札の組み合わせの強さ。4th 以降に最初に動く人を決める（ペア・スリーカードなどだけ。大きいほど強い）
export function upScore(cards) {
    const counts = new Map();
    cards.forEach(c => counts.set(rankValue(c), (counts.get(rankValue(c)) ?? 0) + 1));
    const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    const top = groups[0][1];
    const second = groups[1]?.[1] ?? 0;
    const category = top === 4 ? 4 : top === 3 ? 3 : top === 2 && second === 2 ? 2 : top === 2 ? 1 : 0;
    let score = category;
    for (let i = 0; i < 4; i++) score = score * 15 + (groups[i]?.[0] ?? 0);
    return score;
}

// ブリング・インを決める札の強さ（小さいほど低い）。数字が低いほど低く、同じ数字ならクラブ・ダイヤ・ハート・スペードの順
export const bringInKey = (card) => rankValue(card) * 4 + ['C', 'D', 'H', 'S'].indexOf(suitOf(card));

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
    // players: [{ name, isCPU }]、options: { seed, hands, level, razz }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, hands: normalizeHands(options.hands), ...(options.razz === true && { razz: true }) };
        if (options.level !== undefined) this.options.level = String(options.level); // CPU の強さ（オンライン対戦で、部屋の設定を残す）
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            chips: START_CHIPS,
            down: [],            // 伏せ札（本人だけが見える）
            up: [],              // 表の札（全員に見える）
            inHand: false,       // このハンドで、配られて、まだ降りていない
            allIn: false, street: 0, total: 0, acted: false,
            bets: 0,             // このハンドで、ベット・レイズした回数（全員に見える）
            status: 'play',      // play：チップがある / out：チップが尽きた
            outAt: null          // 尽きたハンドの番号
        }));
        this.phase = 'bet';      // bet：ベット中 / end：終わり
        this.street = FIRST_STREET;
        this.handNo = 0;
        this.dealer = null;
        this.deck = [];
        this.turn = null;
        this.current = 0;        // いまのベットの額（このラウンドに、全員が出す額）
        this.raises = 0;
        this.betMade = false;    // このラウンドで、単位の額のベットが出たか（3rd は、ブリング・インだけでは false）
        this.unit = BET_UNITS[0];
        this.lastHand = null;    // 直前のハンドの結果（全員に見せてよい分だけ）
        this.winners = [];
        this.result = null;      // 終わったら { standings: [{ seat, rank, chips }] }
        // 席ごとの賭け方の記録（全員に見えることだけ：動いた回数・上げた回数・上げて見せ合いになった手の数と、そのうち弱かった数）
        // 保存の形には入れない（操作の記録から再現するときに、同じ値になる）。ビューにも入れず、CPU の読みだけが使う
        this.habits = players.map(() => ({ turns: 0, raises: 0, shows: 0, weak: 0 }));
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.startHand();
    }

    get razz() {
        return this.options.razz === true;
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'end' || this.turn === null ? [] : [this.turn];
    }

    pot() {
        return this.players.reduce((sum, p) => sum + p.total, 0);
    }

    // seat の人が今できること（手番でなければ何もない）
    legalFor(seat) {
        const none = { fold: false, check: false, call: null, bet: null, raise: null };
        if (this.phase === 'end' || seat !== this.turn) return none;
        const p = this.players[seat];
        const owed = this.current - p.street;
        const toBet = this.unit - p.street; // 単位の額まで上げるのに出す額（3rd で、ブリング・インのあとに上げるときは差額）
        return {
            fold: owed > 0,
            check: owed === 0,
            call: owed > 0 ? Math.min(owed, p.chips) : null,
            bet: !this.betMade && p.chips >= toBet ? toBet : null,
            // レイズは、単位の分まで出せるときだけ。出す額（raise）
            raise: this.betMade && this.raises < MAX_RAISES && p.chips >= owed + this.unit ? owed + this.unit : null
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
        const handler = { fold: this.fold, check: this.check, call: this.call, bet: this.bet, raise: this.raise }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        const habit = this.habits[playerId];
        habit.turns++;
        if (command.type === 'bet' || command.type === 'raise') habit.raises++;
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
        if (amount === null) return this.fail(this.betMade ? 'すでにベットされています' : 'チップが足りないので、ベットできません');
        this.pay(p, amount);
        this.current = this.unit;
        this.betMade = true;
        this.raises = 0;
        p.bets++;
        this.reopen(seat);
        this.emit({ type: 'bet', seat, amount, to: this.current, allIn: p.allIn });
        this.log(`${p.name}：ベット（${this.current}まで）${p.allIn ? '（オールイン）' : ''}`);
        this.afterAction(seat);
        return true;
    }

    raise(seat) {
        const p = this.players[seat];
        const amount = this.legalFor(seat).raise;
        if (amount === null) {
            return this.fail(!this.betMade ? 'ベットされていないので、レイズできません' : this.raises >= MAX_RAISES ? `レイズは${MAX_RAISES}回までです` : 'チップが足りないので、レイズできません');
        }
        this.pay(p, amount);
        this.current += this.unit;
        this.raises++;
        p.bets++;
        this.reopen(seat);
        this.emit({ type: 'raise', seat, amount, to: this.current, allIn: p.allIn });
        this.log(`${p.name}：レイズ（${this.current}まで）${p.allIn ? '（オールイン）' : ''}`);
        this.afterAction(seat);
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
        this.turn = null;
        this.dealer = this.dealer === null
            ? alive[Math.floor(this.random() * alive.length)].id
            : this.fromLeftOfDealer().map(i => this.players[i]).find(p => p.status === 'play').id;
        this.players.forEach(p => {
            Object.assign(p, { down: [], up: [], inHand: p.status === 'play', allIn: false, street: 0, total: 0, acted: false, bets: 0 });
        });
        this.deck = shuffle([...DECK], this.random);
        const seats = this.fromLeftOfDealer().filter(i => this.players[i].inHand);
        // 伏せ2枚、表1枚の順に配る
        for (let k = 0; k < 2; k++) seats.forEach(i => this.players[i].down.push(this.deck.shift()));
        seats.forEach(i => this.players[i].up.push(this.deck.shift()));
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
        this.street = FIRST_STREET;
        this.emit({ type: 'deal', no: this.handNo, dealer: this.dealer, antes });
        this.log(`第${this.handNo}ハンド：親は${this.players[this.dealer].name}（アンテ${ANTE}）`);
        this.startBetting(FIRST_STREET);
    }

    // street：3〜7。動ける人が2人に満たなければ、ベットは飛ばす
    startBetting(street) {
        this.phase = 'bet';
        this.street = street;
        this.unit = unitOf(street);
        this.current = 0;
        this.raises = 0;
        this.betMade = false;
        this.players.forEach(p => { p.street = 0; p.acted = false; });
        const able = this.players.filter(p => p.inHand && p.chips > 0);
        if (able.length < 2) return this.endBetting();
        if (street === FIRST_STREET) return this.postBringIn(able);
        // 4th 以降：表の札の組み合わせがいちばん強い人から（ラズはいちばん弱い人。同じなら親の左隣に近い人）
        let first = null;
        let best = -Infinity;
        const strength = this.razz ? upLowScore : upScore;
        this.fromLeftOfDealer().forEach(i => {
            const p = this.players[i];
            if (!p.inHand || p.chips === 0) return;
            const score = strength(p.up);
            if (score > best) {
                best = score;
                first = i;
            }
        });
        this.turn = first;
        this.emit({ type: 'first', seat: first });
        this.log(`${this.players[first].name}：表の札がいちばん${this.razz ? '低い' : '強い'}（${upText(this.players[first].up)}）。最初に動く`);
    }

    // 3rd：表の札がいちばん低い人（ラズはいちばん高い人）が、ブリング・インを出す
    postBringIn(able) {
        const key = this.razz ? (card) => -razzBringInKey(card) : bringInKey;
        const poster = able.reduce((low, p) => (key(p.up[0]) < key(low.up[0]) ? p : low));
        const amount = Math.min(BRING_IN, poster.chips);
        this.pay(poster, amount);
        this.current = BRING_IN;
        this.turn = this.nextToAct(poster.id);
        this.emit({ type: 'bringin', seat: poster.id, amount, card: poster.up[0] });
        this.log(`${poster.name}：ブリング・イン${amount}（表の札がいちばん${this.razz ? '高い' : '低い'}：${cardText(poster.up[0])}）`);
    }

    // seat の次に動く人（ベットに応えていない人）。いなければ null
    nextToAct(seat) {
        const n = this.players.length;
        for (let k = 1; k <= n; k++) {
            const i = (seat + k) % n;
            const p = this.players[i];
            if (p.inHand && p.chips > 0 && (!p.acted || p.street < this.current)) return i;
        }
        return null;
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
        const next = this.nextToAct(seat);
        if (next !== null) {
            this.turn = next;
            return;
        }
        this.endBetting();
    }

    endBetting() {
        if (this.players.filter(p => p.inHand).length === 1) return this.finishUncontested();
        if (this.street === LAST_STREET) return this.showdown();
        this.dealStreet();
    }

    // 次のストリート：残っている全員に、1枚ずつ配る（4th〜6th は表、7th は伏せ）
    dealStreet() {
        const street = this.street + 1;
        this.turn = null;
        const faceUp = street < LAST_STREET;
        this.fromLeftOfDealer().filter(i => this.players[i].inHand).forEach(i => {
            const card = this.deck.shift();
            this.players[i][faceUp ? 'up' : 'down'].push(card);
        });
        this.street = street;
        this.emit({ type: 'street', street, faceUp });
        this.log(`${STREET_NAMES[street]}ストリート：${faceUp ? '表向きで' : '伏せて'}1枚ずつ配る`);
        this.startBetting(street);
    }

    // みんなが降りて、1人だけ残った：伏せ札は開かずに、ポットを取る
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
        const evaluateHand = evaluatorFor(this.razz);
        const evals = new Map(contenders.map(p => [p.id, evaluateHand([...p.down, ...p.up])]));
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
        const shown = contenders.map(p => {
            const ev = evals.get(p.id);
            return { seat: p.id, down: [...p.down], up: [...p.up], best: bestFive([...p.down, ...p.up], this.razz).cards, category: ev.category, name: ev.name, label: ev.label };
        });
        const winners = [...new Set(potResults.flatMap(r => r.winners))];
        // このハンドで上げた人が開いた手は、賭けに見合っていたか（10のペアより弱ければ、弱かったと数える。ラズは数えない）
        if (!this.razz) {
            contenders.filter(p => p.bets > 0).forEach(p => {
                const ev = evals.get(p.id);
                this.habits[p.id].shows++;
                if (ev.category === 0 || (ev.category === 1 && ev.tiebreak[0] < 10)) this.habits[p.id].weak++;
            });
        }
        this.emit({ type: 'showdown', shown, pots: potResults, payouts });
        shown.forEach(s => this.log(`${this.players[s.seat].name}：${[...s.down, ...s.up].map(cardText).join(' ')}（${s.label}）`));
        Object.entries(payouts).forEach(([i, amount]) => this.log(`${this.players[i].name}：${amount}枚を取る`));
        const split = splitResult({ pots: potResults, payouts }, this.players);
        this.lastHand = { no: this.handNo, kind: 'showdown', winners, payouts, pots: split.pots, refund: split.refund, shown: shown.map(s => ({ seat: s.seat, label: s.label, name: s.name })) };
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

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）。伏せ札は枚数だけ
    publicState() {
        return {
            phase: this.phase,
            ...(this.razz && { razz: true }),
            street: this.street,
            turn: this.turn,
            handNo: this.handNo,
            handTotal: this.options.hands,
            dealer: this.dealer,
            pot: this.pot(),
            current: this.current,
            unit: this.unit,
            raises: this.raises,
            betMade: this.betMade,
            rules: { ante: ANTE, bringIn: BRING_IN, units: BET_UNITS, maxRaises: MAX_RAISES, startChips: START_CHIPS },
            lastHand: this.lastHand ? structuredClone(this.lastHand) : null,
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, chips: p.chips, up: [...p.up], downCount: p.down.length,
                inHand: p.inHand, allIn: p.allIn, street: p.street, total: p.total, acted: p.acted, bets: p.bets, status: p.status
            }))
        };
    }

    // downs は、その時点の全員の伏せ札（ビューを作るときに、本人の分だけを残す）
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState(), downs: this.players.map(p => [...p.down]) });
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

// 表の札の並びを、読み上げ用の文字にする（例：♠K ♥K）
function upText(cards) {
    return cards.map(cardText).join(' ');
}
