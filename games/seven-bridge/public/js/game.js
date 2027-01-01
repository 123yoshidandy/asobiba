/**
 * セブンブリッジ（トランプのラミー系）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・山札の並びはシードから決まる）
 *
 * カードは「数字＋マーク」の2文字（例：'AS'・'TD'・'7H'）。数字は A 2〜9 T J Q K（T は10）。マークは S♠・H♥・D♦・C♣。
 * ジョーカーは2枚で 'JO1'・'JO2'。席は時計回りに 0→1→2→…。
 *
 * ルール
 * - 3〜5人。ジョーカー2枚を入れた54枚。各自に7枚を配り、1枚を表にして捨て札の始まりとし、残りを山札にする
 * - 自分の番：①山札から1枚引く、または、捨て札の一番上を取る → ②組を出す・付け札・ジョーカーの入れ替え（何度でも） → ③手札から1枚を捨てる
 * - 組：同じ数字でマークが違う3〜4枚（グループ）、同じマークで数字が続く3枚以上（ラン）。A は 1 としても、K の次の 14 としても使えるが、K→A→2 とは回れない
 * - ジョーカーは、どの札の代わりにもなる。ただし、組には本物の札を2枚以上入れる
 * - 付け札：場にある組（だれの組でもよい）に、手札を足す。グループは4枚まで、ランは両端に続けて足せる
 * - ジョーカーの入れ替え：場の組のジョーカーが代わりをしている札を持っていれば、その札と入れ替えて、ジョーカーを手札に取る
 * - 捨て札を取るのは、その札をすぐ使えるとき（組を作る・付け札・入れ替え）だけ。取った札は、その番のうちに使うまで、手札から捨てられない
 * - 手札がなくなったら上がり（組や付け札で出し切る・最後の1枚を捨てる、どちらでもよい）。上がった人の勝ちで、ラウンドが終わる
 * - 山札がなくなったら、捨て札（一番上を除く）を混ぜ直して山札にする（1ラウンドに1回だけ）。もう一度なくなったら、そのラウンドは流れて、全員0点
 * - 決めたラウンド数（3・5・7）が終わったとき、点の合計が一番多い人の勝ち
 *
 * 点の数え方
 * - 札の点：A は1点、2〜9 はその数字、10・J・Q・K は10点、ジョーカーは15点
 * - 上がった人は、ほかの全員の残った手札の点を、1人ずつからもらう
 * - 7のボーナス：上がった人が、そのラウンドに自分の手札から場に出した7の札（ジョーカーの代わりは数えない）1枚につき、
 *   ほかの全員が5点ずつ余分に払う。上がれなかった人が出した7には、ボーナスはない
 * - 払った点は、そのまま払った人の点から引かれる（合計は0になる）。点の合計が同じなら、その全員を勝ちとする
 *
 * 細かい所で決めたこと
 * - 手札は最後の1枚を捨てて上がってよい（ジョーカーでも）。ジョーカーを捨ててもよい（次の人が取れる）
 * - 取った捨て札を使えなくなったら（ほかの札を先に出して、使い道が消えたとき）、その札も捨てられる
 * - グループのジョーカーは、足りないマークのどれにもなれる。ランのジョーカーは、決まった数字（画面に出す）の代わり
 * - 先に出す人は、ラウンドごとに1つずつ回る
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 5;
export const HAND_SIZE = 7;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANK_CHARS = 'A23456789TJQK';
export const JOKERS = ['JO1', 'JO2'];
export const DECK = [...SUITS.flatMap(s => [...RANK_CHARS].map(r => r + s)), ...JOKERS];
export const ROUND_CHOICES = [3, 5, 7];
export const DEFAULT_ROUNDS = 3;
export const SEVEN_BONUS = 5;       // 上がった人が出した7の1枚ごとに、負けた1人が余分に払う点
export const MAX_RESHUFFLES = 1;    // 山札がなくなったとき、混ぜ直せる回数（1ラウンドあたり）
const MAX_LOGS = 400;
const MAX_EVENTS = 150;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { draw: ['from'], meld: ['cards'], attach: ['cards', 'meld', 'end'], swap: ['card', 'meld'], discard: ['card'] };

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };

export const isJoker = (card) => typeof card === 'string' && card.startsWith('JO');
export const suitOf = (card) => (isJoker(card) ? null : card[1]);
export const rankOf = (card) => (isJoker(card) ? 0 : RANK_CHARS.indexOf(card[0]) + 1); // A=1 … K=13、ジョーカーは0
export const rankLabel = (card) => (isJoker(card) ? 'ジョーカー' : card[0] === 'T' ? '10' : card[0]);
export const cardText = (card) => (isJoker(card) ? 'ジョーカー' : `${SUIT_MARKS[card[1]]}${rankLabel(card)}`);
const isCard = (card) => typeof card === 'string' && DECK.includes(card);
export const isSeven = (card) => !isJoker(card) && card[0] === '7';

// 札の点（A=1、2〜9はその数字、10・J・Q・K=10、ジョーカー=15）
export const cardPoints = (card) => (isJoker(card) ? 15 : Math.min(10, rankOf(card)));
export const handPoints = (cards) => cards.reduce((sum, c) => sum + cardPoints(c), 0);

// 手札の並び：数字順（同じ数字はマークの順）か、マーク順（同じマークは数字の順）。ジョーカーは最後
export function sortCards(cards, mode = 'rank') {
    const key = (c) => (isJoker(c) ? [99, JOKERS.indexOf(c)] : mode === 'suit' ? [SUITS.indexOf(suitOf(c)), rankOf(c)] : [rankOf(c), SUITS.indexOf(suitOf(c))]);
    return [...cards].sort((a, b) => {
        const [a1, a2] = key(a);
        const [b1, b2] = key(b);
        return a1 - b1 || a2 - b2;
    });
}

export const normalizeRounds = (rounds) => (ROUND_CHOICES.includes(Number(rounds)) ? Number(rounds) : DEFAULT_ROUNDS);

// ランの位置（low〜high、A は 1 か 14）の数字を、札の数字（A=1）に直す
const slotRank = (r) => (r === 14 ? 1 : r);
const cardAt = (suit, slot) => RANK_CHARS[slotRank(slot) - 1] + suit;

// ---- 組の形 ----

/**
 * 札の組が、場に出せる形かを調べる。形でなければ null
 * 返す値：グループ { type: 'group', rank, cards } か、ラン { type: 'run', suit, low, high, cards }
 *   ランの cards は、low から high までの並び（ジョーカーは、その位置の代わり）。low・high は 1〜14（A は両端で使える）
 */
export function analyzeMeld(cards) {
    if (!Array.isArray(cards) || cards.length < 3 || !cards.every(isCard) || new Set(cards).size !== cards.length) return null;
    return groupShape(cards) ?? runShape(cards);
}

function groupShape(cards) {
    const reals = cards.filter(c => !isJoker(c));
    if (cards.length > 4 || reals.length < 2) return null;
    const rank = rankOf(reals[0]);
    if (!reals.every(c => rankOf(c) === rank)) return null;
    if (new Set(reals.map(suitOf)).size !== reals.length) return null;
    return { type: 'group', rank, cards: sortCards(cards) };
}

function runShape(cards) {
    const reals = cards.filter(c => !isJoker(c));
    const jokers = cards.filter(isJoker);
    if (cards.length > 13 || reals.length < 2) return null;
    const suit = suitOf(reals[0]);
    if (!reals.every(c => suitOf(c) === suit) || new Set(reals.map(rankOf)).size !== reals.length) return null;
    const hasAce = reals.some(c => rankOf(c) === 1);
    for (const aceHigh of hasAce ? [false, true] : [false]) {
        const ranks = reals.map(c => (aceHigh && rankOf(c) === 1 ? 14 : rankOf(c))).sort((a, b) => a - b);
        let low = ranks[0];
        let high = ranks.at(-1);
        const gaps = high - low + 1 - reals.length;
        if (gaps > jokers.length) continue;
        // 余ったジョーカーは、上（14まで）から、足りなければ下に続ける
        let extra = jokers.length - gaps;
        while (extra > 0 && high < 14) { high++; extra--; }
        while (extra > 0 && low > 1) { low--; extra--; }
        if (extra > 0 || high - low + 1 !== cards.length) continue;
        const spare = [...jokers];
        const slots = [];
        for (let r = low; r <= high; r++) slots.push(ranks.includes(r) ? cardAt(suit, r) : spare.shift());
        return { type: 'run', suit, low, high, cards: slots };
    }
    return null;
}

// 場の組に、手札の札を足した形を返す（足せなければ null）。end：ジョーカーを足す端（'low'・'high'。省くと上、だめなら下）
export function attachCards(meld, cards, end) {
    // 端に続くものから足せなければ、ジョーカーを間にはさむ形を調べる
    // （先の形で足せる札の並びは変えない。保存した対局の再現と、古いサーバーとのオンラインのため）
    return attachInOrder(meld, cards, end) ?? attachBridged(meld, cards, end);
}

// 本物の札を端に続くものから足し、そのあとジョーカーを足す
function attachInOrder(meld, cards, end) {
    if (!Array.isArray(cards) || cards.length === 0 || !cards.every(isCard) || new Set(cards).size !== cards.length) return null;
    if (cards.some(c => meld.cards.includes(c))) return null;
    if (meld.type === 'group') {
        const suits = new Set(meld.cards.filter(c => !isJoker(c)).map(suitOf));
        const next = [...meld.cards];
        for (const c of cards) {
            if (next.length >= 4) return null;
            if (!isJoker(c)) {
                if (rankOf(c) !== meld.rank || suits.has(suitOf(c))) return null;
                suits.add(suitOf(c));
            }
            next.push(c);
        }
        return { ...meld, cards: sortCards(next) };
    }
    let { low, high } = meld;
    const slots = [...meld.cards];
    let pending = [...cards];
    // 本物の札を、続くものから足す（足せる順に何度か見る）
    for (let progress = true; progress && pending.length > 0;) {
        progress = false;
        for (const c of [...pending]) {
            if (isJoker(c)) continue;
            if (suitOf(c) !== meld.suit) return null;
            const r = rankOf(c);
            if (r === high + 1 || (r === 1 && high === 13)) {
                slots.push(c);
                high++;
            } else if (r === low - 1) {
                slots.unshift(c);
                low--;
            } else continue;
            pending = pending.filter(x => x !== c);
            progress = true;
        }
    }
    for (const c of pending) {
        if (!isJoker(c)) return null;
        const up = end === 'low' ? false : end === 'high' ? true : high < 14;
        if (up) {
            if (high >= 14) return null;
            slots.push(c);
            high++;
        } else {
            if (low <= 1) return null;
            slots.unshift(c);
            low--;
        }
    }
    if (slots.length > 13) return null;
    return { ...meld, low, high, cards: slots };
}

// 連番に、ジョーカーで間を埋めて本物の札を足した形（足せなければ null）。使う間のジョーカーが少ない置き方を選ぶ（同じなら A は上）
function attachBridged(meld, cards, end) {
    if (meld.type !== 'run' || !Array.isArray(cards) || !cards.every(isCard) || new Set(cards).size !== cards.length) return null;
    if (cards.some(c => meld.cards.includes(c))) return null;
    const jokers = cards.filter(isJoker);
    const reals = cards.filter(c => !isJoker(c));
    if (jokers.length === 0 || reals.length === 0 || reals.some(c => suitOf(c) !== meld.suit)) return null;
    let best = null;
    for (const aceSlot of reals.some(c => rankOf(c) === 1) ? [14, 1] : [null]) {
        const at = new Map(reals.map(c => [rankOf(c) === 1 ? aceSlot : rankOf(c), c]));
        if (at.size !== reals.length || [...at.keys()].some(r => r >= meld.low && r <= meld.high)) continue;
        const low = Math.min(meld.low, ...at.keys());
        const high = Math.max(meld.high, ...at.keys());
        const gaps = (meld.low - low) + (high - meld.high) - reals.length;
        if (gaps <= jokers.length && (!best || gaps < best.gaps)) best = { at, low, high, gaps };
    }
    if (!best) return null;
    const spare = [...jokers];
    const slots = [];
    for (let r = best.low; r <= best.high; r++) {
        slots.push(r >= meld.low && r <= meld.high ? meld.cards[r - meld.low] : best.at.get(r) ?? spare.shift());
    }
    let { low, high } = best;
    for (const c of spare) {
        const up = end === 'low' ? false : end === 'high' ? true : high < 14;
        if (up) {
            if (high >= 14) return null;
            slots.push(c);
            high++;
        } else {
            if (low <= 1) return null;
            slots.unshift(c);
            low--;
        }
    }
    if (slots.length > 13) return null;
    return { ...meld, low, high, cards: slots };
}

// 場の組のジョーカーと、手札の本物の札を入れ替えた形を返す。{ meld, joker }（できなければ null）
export function swapJoker(meld, card) {
    if (!isCard(card) || isJoker(card)) return null;
    if (meld.type === 'run') {
        if (suitOf(card) !== meld.suit) return null;
        const r = rankOf(card);
        const index = meld.cards.findIndex((c, i) => isJoker(c) && slotRank(meld.low + i) === r);
        if (index < 0) return null;
        const cards = [...meld.cards];
        const joker = cards[index];
        cards[index] = card;
        return { meld: { ...meld, cards }, joker };
    }
    if (rankOf(card) !== meld.rank || meld.cards.some(c => !isJoker(c) && suitOf(c) === suitOf(card))) return null;
    const index = meld.cards.findIndex(isJoker);
    if (index < 0) return null;
    const cards = [...meld.cards];
    const joker = cards[index];
    cards[index] = card;
    return { meld: { ...meld, cards: sortCards(cards) }, joker };
}

// ジョーカーが代わりをしている札（ランは位置から決まる。グループは決まらないので null）
export function jokerStandsFor(meld, joker) {
    if (meld.type !== 'run') return null;
    const i = meld.cards.indexOf(joker);
    return i < 0 ? null : cardAt(meld.suit, meld.low + i);
}

// 手札から作れる組を、すべて挙げる（札の組の配列。ジョーカーは、手札にあるものを先から使う）
export function enumerateMelds(hand) {
    const jokers = hand.filter(isJoker);
    const real = hand.filter(c => !isJoker(c));
    const found = new Map();
    const add = (cards) => {
        const sorted = sortCards(cards);
        found.set(sorted.join(' '), sorted);
    };
    // グループ
    for (let rank = 1; rank <= 13; rank++) {
        const same = real.filter(c => rankOf(c) === rank);
        for (let mask = 1; mask < 1 << same.length; mask++) {
            const picked = same.filter((_, i) => mask & (1 << i));
            if (picked.length < 2) continue;
            for (let j = 0; j <= jokers.length; j++) {
                if (picked.length + j >= 3 && picked.length + j <= 4) add([...picked, ...jokers.slice(0, j)]);
            }
        }
    }
    // ラン
    for (const suit of SUITS) {
        const has = (slot) => real.includes(cardAt(suit, slot));
        for (let low = 1; low <= 12; low++) {
            let missing = 0;
            let count = 0;
            for (let high = low; high <= 14; high++) {
                if (high - low + 1 > 13) break;
                if (has(high)) count++;
                else missing++;
                if (missing > jokers.length) break;
                if (high - low + 1 < 3 || count < 2) continue;
                const cards = [];
                for (let r = low; r <= high; r++) if (has(r)) cards.push(cardAt(suit, r));
                add([...cards, ...jokers.slice(0, missing)]);
            }
        }
    }
    return [...found.values()].filter(cards => analyzeMeld(cards));
}

// hand の中の札を、同じ組に何度も入れずに、場に付けられるだけ付ける（付けられた札の集まりを返す）
export function attachClosure(meld, pool) {
    const placed = new Set();
    let current = meld;
    for (let progress = true; progress;) {
        progress = false;
        for (const c of pool) {
            if (placed.has(c)) continue;
            const next = attachCards(current, [c]);
            if (next) {
                current = next;
                placed.add(c);
                progress = true;
            }
        }
    }
    return placed;
}

// card（手札にある）が、組を作る・付け札・入れ替えのどれかに使えるか
export function cardUsable(hand, melds, card) {
    if (enumerateMelds(hand).some(m => m.includes(card))) return true;
    // 付け札は、本物の札を続けて付けていく形まで数える（ジョーカーを何枚も足して届かせる形は数えない）
    const pool = hand.filter(c => !isJoker(c) || c === card);
    return melds.some(meld => swapJoker(meld, card) !== null || attachClosure(meld, pool).has(card));
}

// 手札のジョーカーで間を埋めれば、card を場の連番に付けられるときの付け方 { cards, meld: 組の id }（なければ null）。使う札が少ないものを選ぶ
export function bridgeAttach(hand, melds, card) {
    if (isJoker(card) || !hand.includes(card) || !hand.some(isJoker)) return null;
    let best = null;
    for (const meld of melds) {
        if (meld.type !== 'run' || meld.suit !== suitOf(card)) continue;
        const others = hand.filter(c => c !== card && (isJoker(c) || suitOf(c) === meld.suit));
        for (let mask = 1; mask < 1 << others.length; mask++) {
            const cards = [card, ...others.filter((_, i) => mask & (1 << i))];
            if ((!best || cards.length < best.cards.length) && cards.some(isJoker) && attachCards(meld, cards)) best = { cards, meld: meld.id };
        }
    }
    return best;
}

// 捨て札から取る札（取った札）に、使い道があるか。取るとき・取った札を持ったまま捨てるとき・画面のボタンが、この判定を使う
// bridged：ジョーカーで間を埋める付け札まで数える（取るときは true。取ったあとは、その付け方で取ったときだけ true）
export function usableTaken(hand, melds, card, bridged) {
    return cardUsable(hand, melds, card) || (bridged && bridgeAttach(hand, melds, card) !== null);
}

// 札を出せない理由（出せるなら null）
export function whyNotMeld(cards) {
    if (!cards || cards.length < 3) return '3枚以上を選びます';
    if (cards.filter(isJoker).length > cards.length - 2) return 'ジョーカーのほかに、本物の札が2枚は要ります';
    return analyzeMeld(cards) ? null : '同じ数字の組（マークは別々）か、同じマークの連番にします';
}

export const meldText = (meld) => (meld.type === 'group' ? `同じ数字（${rankLabel(meld.cards.find(c => !isJoker(c)))}）` : `${SUIT_MARKS[meld.suit]}の連番`);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rounds, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, rounds: normalizeRounds(options.rounds) };
        // オンライン対戦の CPU の強さ（ルールには関わらない。保存して、読み込んだあとも同じ強さで続ける）
        if (typeof options.cpuLevel === 'string') this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], score: 0
        }));
        this.round = 0;
        this.phase = 'draw';         // draw：引く / main：組を出す・捨てる / end：終わり
        this.turn = 0;
        this.stock = [];             // 山札（上は末尾）
        this.pile = [];              // 捨て札（一番上は末尾）
        this.melds = [];             // 場の組
        this.meldSeq = 0;
        this.mustUse = null;         // 取った捨て札（使うまで捨てられない）
        this.bridged = false;        // 取った札が、ジョーカーで間を埋める付け札でだけ使える形だった
        this.reshuffles = 0;
        this.sevens = [];            // ラウンド中に、各自が出した7の枚数
        this.known = [];             // 捨て札から取って、まだ手札にある札（みんなが知っている）
        this.thrown = [];            // 各自がこのラウンドに捨てた札
        this.turnActions = 0;        // この番にした操作の数
        this.winners = [];
        this.lastRound = null;       // 前のラウンドの結果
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

    get count() {
        return this.players.length;
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    meldById(id) {
        return this.melds.find(m => m.id === id) ?? null;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handlers = { draw: { draw: this.draw }, main: { meld: this.meld, attach: this.attach, swap: this.swap, discard: this.discard } };
        const handler = handlers[this.phase]?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail(this.phase === 'draw' ? 'まず、山札か捨て札から取ります' : '今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => {
            if (command[key] !== undefined) recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key];
        });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'draw', from: 'stock' | 'discard' }
    draw(seat, { from }) {
        const player = this.players[seat];
        if (from === 'discard') {
            const top = this.pile.at(-1);
            if (top === undefined) return this.fail('捨て札がありません');
            if (!usableTaken([...player.hand, top], this.melds, top, true)) return this.fail('その札はすぐには使えません。捨て札は、組・付け札・入れ替えに使えるときだけ取れます');
            this.bridged = !cardUsable([...player.hand, top], this.melds, top);
            this.pile.pop();
            player.hand = sortCards([...player.hand, top]);
            this.known[seat].push(top);
            this.mustUse = top;
            this.phase = 'main';
            this.turnActions = 0;
            this.emit({ type: 'draw', seat, from, card: top });
            this.log(`${player.name}：捨て札の${cardText(top)}を取りました`);
            return true;
        }
        if (from !== 'stock') return this.fail('取る場所が正しくありません');
        const card = this.stock.pop();
        player.hand = sortCards([...player.hand, card]);
        this.mustUse = null;
        this.bridged = false;
        this.phase = 'main';
        this.turnActions = 0;
        this.emit({ type: 'draw', seat, from, card });
        this.log(`${player.name}：山札から引きました`);
        return true;
    }

    // 手札にある札かを確かめる（重なりなし）
    ownCards(seat, cards) {
        if (!Array.isArray(cards) || cards.length === 0 || new Set(cards).size !== cards.length) return null;
        const hand = this.players[seat].hand;
        return cards.every(c => hand.includes(c)) ? cards : null;
    }

    // 手札から、cards を場に出した（出した7を数え、取った札を使ったことにする）
    lay(seat, cards) {
        const player = this.players[seat];
        player.hand = player.hand.filter(c => !cards.includes(c));
        this.sevens[seat] += cards.filter(isSeven).length;
        if (this.mustUse && cards.includes(this.mustUse)) {
            this.mustUse = null;
            this.bridged = false;
        }
        this.forget(seat, cards);
        this.turnActions++;
    }

    forget(seat, cards) {
        this.known[seat] = this.known[seat].filter(c => !cards.includes(c));
    }

    // { type: 'meld', cards }：新しい組を出す
    meld(seat, { cards }) {
        if (!this.ownCards(seat, cards)) return this.fail('持っていない札です');
        const shape = analyzeMeld(cards);
        if (!shape) return this.fail(whyNotMeld(cards) ?? '組になっていません');
        const meld = { id: `m${++this.meldSeq}`, owner: seat, ...shape };
        this.melds.push(meld);
        this.lay(seat, cards);
        this.emit({ type: 'meld', seat, meld: structuredClone(meld) });
        this.log(`${this.players[seat].name}：${meld.cards.map(cardText).join(' ')}（${meldText(meld)}）を出しました`);
        if (this.players[seat].hand.length === 0) this.finishRound(seat);
        return true;
    }

    // { type: 'attach', cards, meld: 組の id, end?: 'low' | 'high' }：場の組に札を足す
    attach(seat, { cards, meld: meldId, end }) {
        if (!this.ownCards(seat, cards)) return this.fail('持っていない札です');
        const meld = this.meldById(meldId);
        if (!meld) return this.fail('その組はありません');
        if (end !== undefined && end !== 'low' && end !== 'high') return this.fail('足す端が正しくありません');
        const next = attachCards(meld, cards, end);
        if (!next) return this.fail('その札は、その組に付けられません');
        Object.assign(meld, next);
        this.lay(seat, cards);
        this.emit({ type: 'attach', seat, meldId, cards: [...cards], meld: structuredClone(meld) });
        this.log(`${this.players[seat].name}：${cards.map(cardText).join(' ')}を付けました`);
        if (this.players[seat].hand.length === 0) this.finishRound(seat);
        return true;
    }

    // { type: 'swap', card, meld: 組の id }：場の組のジョーカーを、本物の札と入れ替えて、ジョーカーを取る
    swap(seat, { card, meld: meldId }) {
        if (!this.ownCards(seat, [card])) return this.fail('持っていない札です');
        const meld = this.meldById(meldId);
        if (!meld) return this.fail('その組はありません');
        const result = swapJoker(meld, card);
        if (!result) return this.fail('その札では、ジョーカーと入れ替えられません');
        Object.assign(meld, result.meld);
        const player = this.players[seat];
        this.lay(seat, [card]);
        player.hand = sortCards([...player.hand, result.joker]);
        this.emit({ type: 'swap', seat, meldId, card, joker: result.joker, meld: structuredClone(meld) });
        this.log(`${player.name}：${cardText(card)}とジョーカーを入れ替えました`);
        return true;
    }

    // { type: 'discard', card }：札を1枚捨てて、番を終える。手札がなくなったら上がり
    discard(seat, { card }) {
        const player = this.players[seat];
        if (!this.ownCards(seat, [card])) return this.fail('持っていない札です');
        // 取った捨て札を使えるうちは、先に使う
        if (this.mustUse && player.hand.includes(this.mustUse) && usableTaken(player.hand, this.melds, this.mustUse, this.bridged)) {
            return this.fail(`取った${cardText(this.mustUse)}を、先に使います`);
        }
        player.hand = player.hand.filter(c => c !== card);
        this.forget(seat, [card]);
        this.mustUse = null;
        this.bridged = false;
        this.pile.push(card);
        this.thrown[seat].push(card);
        this.emit({ type: 'discard', seat, card });
        this.log(`${player.name}：${cardText(card)}を捨てました`);
        if (player.hand.length === 0) this.finishRound(seat);
        else this.nextTurn(seat);
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => { p.hand = []; });
        for (let i = 0; i < HAND_SIZE; i++) this.players.forEach(p => p.hand.push(deck.pop()));
        this.players.forEach(p => { p.hand = sortCards(p.hand); });
        this.pile = [deck.pop()];
        this.stock = deck;
        this.melds = [];
        this.meldSeq = 0;
        this.mustUse = null;
        this.bridged = false;
        this.reshuffles = 0;
        this.sevens = this.players.map(() => 0);
        this.known = this.players.map(() => []);
        this.thrown = this.players.map(() => []);
        this.turnActions = 0;
        this.phase = 'draw';
        this.turn = (this.round - 1) % this.count;
        this.log(`第${this.round}ラウンド`);
        this.emit({ type: 'deal', round: this.round, hands: this.hands() });
        this.beginTurn();
    }

    hands() {
        return this.players.map(p => [...p.hand]);
    }

    nextTurn(seat) {
        this.turn = (seat + 1) % this.count;
        this.phase = 'draw';
        this.mustUse = null;
        this.bridged = false;
        this.emit({ type: 'turn', seat: this.turn });
        this.beginTurn();
    }

    // 番の初めに、山札がなければ混ぜ直す。それもできなければ、ラウンドを流す
    beginTurn() {
        if (this.stock.length > 0) return;
        if (this.reshuffles < MAX_RESHUFFLES && this.pile.length > 1) {
            const top = this.pile.pop();
            this.stock = shuffle(this.pile, this.random);
            this.pile = [top];
            this.reshuffles++;
            this.emit({ type: 'reshuffle' });
            this.log('山札がなくなったので、捨て札を混ぜ直しました');
            return;
        }
        this.finishRound(null);
    }

    // winner が上がった（null なら流れた）。点を数えて、次のラウンドか終わりへ
    finishRound(winner) {
        const hands = this.hands();
        const deltas = this.players.map(() => 0);
        const details = this.players.map(p => ({ seat: p.id, handPoints: handPoints(p.hand), bonus: 0 }));
        if (winner !== null) {
            const bonus = SEVEN_BONUS * this.sevens[winner];
            details.forEach(d => {
                if (d.seat === winner) return;
                d.bonus = bonus;
                deltas[d.seat] -= d.handPoints + bonus;
                deltas[winner] += d.handPoints + bonus;
            });
        }
        this.players.forEach(p => { p.score += deltas[p.id]; });
        this.lastRound = { round: this.round, winner };
        const result = {
            type: 'roundEnd', round: this.round, winner, sevens: winner === null ? 0 : this.sevens[winner],
            hands, details, deltas, scores: this.players.map(p => p.score)
        };
        this.phase = this.round >= this.options.rounds ? 'end' : 'draw';
        this.emit(result);
        this.log(winner === null
            ? `第${this.round}ラウンドは流れました`
            : `第${this.round}ラウンド：${this.players[winner].name}が上がりました（+${deltas[winner]}点${this.sevens[winner] > 0 ? `・7が${this.sevens[winner]}枚` : ''}）`);
        if (this.round >= this.options.rounds) return this.endGame();
        this.players.forEach(p => { p.hand = []; });
        return this.deal();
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
            turn: this.turn,
            stockCount: this.stock.length,
            discard: [...this.pile],
            melds: structuredClone(this.melds),
            mustUse: this.mustUse,
            ...(this.bridged ? { bridged: true } : {}),
            reshuffles: this.reshuffles,
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, score: p.score,
                sevens: this.sevens[p.id] ?? 0, known: [...(this.known[p.id] ?? [])], thrown: [...(this.thrown[p.id] ?? [])]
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
