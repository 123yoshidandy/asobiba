/**
 * ラミー（トランプの基本のラミー。2〜4人）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・山札の並びはシードから決まる）
 *
 * カードは「数字＋マーク」の2文字（例：'AS'・'TD'・'7H'）。数字は A 2〜9 T J Q K（T は10）。マークは S♠・H♥・D♦・C♣。ジョーカーはなし（52枚）。
 * 席は 0 から人数ぶん。
 *
 * ルール
 * - 手札は、2人なら10枚、3〜4人なら7枚。1枚を表にして捨て札の始まり（上札）とし、残りを山札にする。最初に動く人は、ラウンドごとに交代する
 * - 組（メルド）：同じ数字で、マークが違う3〜4枚（セット）。同じマークで数字が続く3枚以上（ラン）。
 *   ラン の A は、2の前（A-2-3）にも、K の後（Q-K-A）にも使える。ただし K をまたいだ続き（K-A-2）は組にならない
 * - 自分の番は、次の順に進む
 *   ① 山札から1枚引く、または、捨て札の一番上を取る
 *   ② 好きなだけ、手札の組を場に出す（出す）、場にある組（だれの組でもよい）に手札の札を足す（足す）
 *   ③ 手札から1枚を捨てて、番を終える。捨て札から取った札は、その番には捨てられない（それしか残っていないときは捨てられる）
 * - 場に出したり足したりして、手札がなくなったら上がり（最後の1枚を捨てて上がってもよい）
 * - ラウンドの点：上がった人が、ほかの人の手札に残った札の点の合計をもらう。札の点は A=1・2〜10=その数・J Q K=10
 * - 捨てたあとで山札がなくなったら、そのラウンドは終わり。手札の点がいちばん少ない人が、ほかの人との差の合計をもらう（いちばん少ない人が同点なら、点は動かない）
 * - 決めたラウンド数（1・3・5）を終えて、合計の点がいちばん多い人の勝ち（同点なら、同点の人みんなの勝ち）
 *
 * 遊び方（options.rummy500）：ラミー500
 * - 手札は、2人なら13枚、3〜4人なら7枚
 * - 捨て札は、好きな札と、その上の札をまとめて取れる。2枚以上を取るときは、いちばん下の札を、すぐに組に使う（出すか、足す）。一番上の1枚だけなら、使わなくてよい（その札は、その番には捨てられない）
 * - 自分が出した札・足した札の点が自分の点になり、手札に残った札の点を引く。札の点は 2〜10=その数・J Q K=10・A=15（A-2-3 と続くランの A は1）
 * - 上がるか、山札がなくなって、だれかが捨て札を取らなくなったら、ラウンドの終わり。山札がないときは、取った札を必ず組に使う
 * - 500点以上になった人がいて、一番が1人なら終わり（同点なら次のラウンド。100ラウンドで打ち切る）
 *
 * 細かい所で決めたこと
 * - ジョーカーは使わない。捨て札は、一番上の1枚だけ取れる（何枚かまとめては取れない）
 * - 場の組には、出した人の名前を付けて見せるが、足すのは、だれでも、どの組にでもできる
 * - 山札がなくなっても、捨て札を切り直さない（終わらない試合をなくすため）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZES = { 2: 10, 3: 7, 4: 7 };
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANK_CHARS = 'A23456789TJQK';
export const DECK = SUITS.flatMap(s => [...RANK_CHARS].map(r => r + s));
export const ROUND_CHOICES = [1, 3, 5];
export const DEFAULT_ROUNDS = 3;
const MAX_LOGS = 400;
const MAX_EVENTS = 150;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { draw: ['from', 'card'], meld: ['cards'], layoff: ['card', 'meld'], discard: ['card'] };

export const HAND_SIZES_500 = { 2: 13, 3: 7, 4: 7 };
export const TARGET_500 = 500;
const MAX_ROUNDS_500 = 100;
// 組の分け方を探す節の上限（手札が多いとき。ラミー500 は捨て札をまとめて取れる）
const ARRANGE_NODES = 4000;

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };

export const suitOf = (card) => card[1];
export const rankOf = (card) => RANK_CHARS.indexOf(card[0]) + 1; // A=1 … K=13
export const rankLabel = (card) => (card[0] === 'T' ? '10' : card[0]);
export const cardText = (card) => `${SUIT_MARKS[card[1]]}${rankLabel(card)}`;
const isCard = (card) => typeof card === 'string' && DECK.includes(card);

// 札の点（A=1、2〜10はその数、J・Q・K=10）
export const cardPoints = (card) => Math.min(10, rankOf(card));
export const handPoints = (cards) => cards.reduce((sum, c) => sum + cardPoints(c), 0);
// ラミー500 の札の点（手札に残ったとき）と、場に置いたときの点（A-2-3 と続くランの A は1）
export const points500 = (card) => (card[0] === 'A' ? 15 : cardPoints(card));
export const handPoints500 = (cards) => cards.reduce((sum, c) => sum + points500(c), 0);
export const laidPoints = (meld, card) => (card[0] === 'A' && meld.type === 'run' && meld.low === 1 ? 1 : points500(card));

// 手札の並び：数字順（同じ数字はマークの順）か、マーク順（同じマークは数字の順）
export function sortCards(cards, mode = 'rank') {
    const key = (c) => (mode === 'suit' ? [SUITS.indexOf(suitOf(c)), rankOf(c)] : [rankOf(c), SUITS.indexOf(suitOf(c))]);
    return [...cards].sort((a, b) => {
        const [a1, a2] = key(a);
        const [b1, b2] = key(b);
        return a1 - b1 || a2 - b2;
    });
}

export const normalizeRounds = (rounds) => (ROUND_CHOICES.includes(Number(rounds)) ? Number(rounds) : DEFAULT_ROUNDS);
export const normalizeCount = (count) => (Number(count) >= MIN_PLAYERS && Number(count) <= MAX_PLAYERS ? Math.floor(Number(count)) : 2);

// ---- 組の形 ----

/**
 * 札の集まりが組の形かを調べる。形でなければ null
 * 返す値：セット { type: 'set', rank, cards } か、ラン { type: 'run', suit, low, high, cards }
 * ラン の low・high は並びの位置（A は、低いなら1、高いなら14）。cards は、セットはマーク順・ランは並びの順
 */
export function meldShape(cards) {
    if (!Array.isArray(cards) || cards.length < 3 || cards.length > 13 || !cards.every(isCard) || new Set(cards).size !== cards.length) return null;
    const first = cards[0];
    if (cards.every(c => rankOf(c) === rankOf(first))) {
        if (cards.length > 4) return null;
        return { type: 'set', rank: rankOf(first), cards: sortCards(cards, 'suit') };
    }
    if (!cards.every(c => suitOf(c) === suitOf(first))) return null;
    const aces = cards.filter(c => c[0] === 'A');
    const ranks = cards.filter(c => c[0] !== 'A').map(rankOf).sort((a, b) => a - b);
    for (let i = 1; i < ranks.length; i++) if (ranks[i] !== ranks[i - 1] + 1) return null;
    let low = ranks[0];
    let high = ranks.at(-1);
    if (aces.length === 1) {
        if (low === 2) low = 1;
        else if (high === 13) high = 14;
        else return null;
    }
    const position = (c) => (c[0] === 'A' ? (low === 1 ? 1 : 14) : rankOf(c));
    return { type: 'run', suit: suitOf(first), low, high, cards: [...cards].sort((a, b) => position(a) - position(b)) };
}

// 手札の中で作れる組を、すべて挙げる（札の配列の配列）
export function findMelds(cards) {
    const found = [];
    for (let rank = 1; rank <= 13; rank++) {
        const same = cards.filter(c => rankOf(c) === rank);
        if (same.length < 3) continue;
        if (same.length === 3) found.push([...same]);
        else for (let skip = 0; skip < 4; skip++) found.push(same.filter((_, i) => i !== skip), [...same]);   // 4枚あれば、3枚の組4通りと4枚の組
    }
    for (const suit of SUITS) {
        // 並びの位置ごとの札（A は1と14の両方に置く）
        const at = new Map();
        for (const c of cards) {
            if (suitOf(c) !== suit) continue;
            at.set(rankOf(c), c);
            if (c[0] === 'A') at.set(14, c);
        }
        const positions = [...at.keys()].sort((a, b) => a - b);
        for (let start = 0; start < positions.length; start++) {
            let end = start;
            while (end + 1 < positions.length && positions[end + 1] === positions[end] + 1) end++;
            for (let to = start + 2; to <= end; to++) {
                const run = positions.slice(start, to + 1).map(p => at.get(p));
                if (new Set(run).size === run.length) found.push(run);
            }
        }
    }
    const seen = new Set();
    return found.filter(m => {
        const key = [...m].sort().join(' ');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

const arrangementCache = new Map();
const CACHE_MAX = 20000;

// 手札を組に分ける。残りの札の点が最も少ない分け方を探す
function searchArrangement(cards, five) {
    const n = cards.length;
    // 打ち切ることがあるときは、並びによって答えが変わらないように、そろえてから探す
    const limit = five || n > 14 ? ARRANGE_NODES : Infinity;
    if (limit !== Infinity) cards = [...cards].sort((a, b) => DECK.indexOf(a) - DECK.indexOf(b));
    const index = new Map(cards.map((c, i) => [c, i]));
    const pts = cards.map(five ? points500 : cardPoints);
    let nodes = 0;
    const byLow = Array.from({ length: n }, () => []);
    for (const meld of findMelds(cards)) {
        const ids = meld.map(c => index.get(c));
        byLow[Math.min(...ids)].push({ mask: ids.reduce((m, i) => m | (1n << BigInt(i)), 0n), meld });
    }
    let best = Infinity;
    let found = null;
    const chosen = [];
    const dfs = (i, used, dead) => {
        if (dead >= best || (++nodes > limit && found)) return;
        if (i === n) {
            best = dead;
            found = { melds: [...chosen], used };
            return;
        }
        if (used & (1n << BigInt(i))) return dfs(i + 1, used, dead);
        for (const { mask, meld } of byLow[i]) {
            if (mask & used) continue;
            chosen.push(meld);
            dfs(i + 1, used | mask, dead);
            chosen.pop();
        }
        dfs(i + 1, used, dead + pts[i]);
    };
    dfs(0, 0n, 0);
    return { melds: found.melds, deadwood: cards.filter((_, i) => !(found.used & (1n << BigInt(i)))), points: best };
}

const keyOf = (cards) => cards.map(c => DECK.indexOf(c)).sort((a, b) => a - b).join(',');

// 手札を組に分ける：残りの札の点が最も少ない分け方 { melds: [[札]], deadwood: [札], points }（出せる組のヒントと CPU が使う）
export function bestArrangement(cards, five = false) {
    const key = (five ? '5:' : '') + keyOf(cards);
    let hit = arrangementCache.get(key);
    if (!hit) {
        hit = searchArrangement(cards, five);
        if (arrangementCache.size >= CACHE_MAX) arrangementCache.clear();
        arrangementCache.set(key, hit);
    }
    return { melds: hit.melds.map(m => [...m]), deadwood: [...hit.deadwood], points: hit.points };
}

// ---- 場の組に足す ----

// 組 meld に、札 card を足せるか
export function canLayoff(meld, card) {
    if (!isCard(card) || meld.cards.includes(card)) return false;
    if (meld.type === 'set') return meld.cards.length < 4 && rankOf(card) === meld.rank && !meld.cards.some(c => suitOf(c) === suitOf(card));
    if (suitOf(card) !== meld.suit) return false;
    const positions = card[0] === 'A' ? [1, 14] : [rankOf(card)];
    return positions.some(p => p === meld.low - 1 || p === meld.high + 1);
}

// 組に札を足した形を返す（足せなければ null）
export function layoffInto(meld, card) {
    return canLayoff(meld, card) ? meldShape([...meld.cards, card]) : null;
}

// 場の組（melds）に、手札の札を足せる組み合わせを、すべて挙げる { card, meld: 組の id }[]
export function layoffMoves(melds, hand) {
    const moves = [];
    for (const card of hand) for (const meld of melds) if (canLayoff(meld, card)) moves.push({ card, meld: meld.id });
    return moves;
}

// 手札 hand と場 table で、札 card をすぐに使えるか（場の組に足せるか、手札の組に入る）
export const usableNow = (card, hand, table) => table.some(m => canLayoff(m, card)) || findMelds(hand).some(m => m.includes(card));

// ラミー500 で、捨て札のうち取れる札（その札と上の札をまとめて取る）。下の札から順
export function takeableCards(pile, hand, table, stockCount) {
    return pile.filter((card, i) => {
        if (i === pile.length - 1 && stockCount > 0) return true;
        return usableNow(card, [...hand, ...pile.slice(i)], table);
    });
}

export const meldText = (meld) => (meld.type === 'set' ? `セット（${rankLabel(meld.cards[0])}）` : `ラン（${SUIT_MARKS[meld.suit]}${meld.cards.map(rankLabel).join('')}）`);

/**
 * ラウンドの点を計算する（Game の外でも使えるように分けてある）
 * hands：各席の、残った札の点（上がった人は0）。out：上がった席（山札がなくなって終わったときは null）
 * 返す値：{ winner, points }（winner が null なら点は動かない）
 */
export function scoreRound(points, out) {
    if (out !== null) return { winner: out, points: points.reduce((sum, p, seat) => (seat === out ? sum : sum + p), 0) };
    const low = Math.min(...points);
    const lows = points.filter(p => p === low).length;
    if (lows > 1) return { winner: null, points: 0 };
    const winner = points.indexOf(low);
    return { winner, points: points.reduce((sum, p) => sum + p - low, 0) };
}

export default class Game {
    // players: [{ name, isCPU }]（2〜4人）、options: { seed, rounds, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('人数は2〜4人です');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, rounds: normalizeRounds(options.rounds), ...(options.rummy500 ? { rummy500: true } : {}) };
        this.five = !!options.rummy500;
        // オンライン対戦の CPU の強さ（ルールには関わらない。保存して、読み込んだあとも同じ強さで続ける）
        if (typeof options.cpuLevel === 'string') this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], score: 0
        }));
        this.round = 0;
        this.phase = 'draw';         // draw：引く / play：出す・足す・捨てる / end：終わり
        this.turn = 0;
        this.starter = 0;
        this.stock = [];             // 山札（上は末尾）
        this.pile = [];              // 捨て札（一番上は末尾）
        this.taken = null;           // この番に捨て札から取った札
        this.must = null;            // ラミー500：この番に、先に使わなければならない札
        this.laid = [];              // ラミー500：このラウンドに場へ置いた札の点
        this.known = [];             // 捨て札から取って、まだ手札にある札（みんなが知っている）
        this.thrown = [];            // 各自がこのラウンドに捨てた札
        this.table = [];             // 場の組 { id, owner, type, … }
        this.meldSeq = 0;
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
        return this.phase === 'end' ? [] : [this.turn];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handlers = { draw: { draw: this.draw }, play: { meld: this.meld, layoff: this.layoff, discard: this.discard } };
        const handler = handlers[this.phase]?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
            return this.fail(this.phase === 'draw' ? 'まず、山札か捨て札から取ります' : '今はその操作はできません');
        }
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => {
            if (command[key] !== undefined) recorded[key] = structuredClone(command[key]);
        });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'draw', from: 'stock' | 'discard' }
    draw(seat, { from, card: wanted }) {
        const player = this.players[seat];
        if (this.five && from === 'pass') {
            if (this.stock.length > 0) return this.fail('山札があるうちは、終えられません');
            this.log(`${player.name}：捨て札を取りませんでした`);
            this.finishRound(null);
            return true;
        }
        if (this.five && from === 'discard') return this.takePile(seat, wanted ?? this.pile.at(-1));
        if (from === 'discard') {
            const top = this.pile.at(-1);
            if (top === undefined) return this.fail('捨て札がありません');
            if (wanted !== undefined && wanted !== top) return this.fail('取れるのは、一番上の1枚だけです');
            this.pile.pop();
            player.hand = sortCards([...player.hand, top], 'suit');
            this.known[seat].push(top);
            this.taken = top;
            this.phase = 'play';
            this.emit({ type: 'draw', seat, from, card: top });
            this.log(`${player.name}：捨て札の${cardText(top)}を取りました`);
            return true;
        }
        if (from !== 'stock') return this.fail('取る場所が正しくありません');
        if (this.stock.length === 0) return this.fail('山札がありません');
        const card = this.stock.pop();
        player.hand = sortCards([...player.hand, card], 'suit');
        this.taken = null;
        this.phase = 'play';
        this.emit({ type: 'draw', seat, from, card });
        this.log(`${player.name}：山札から引きました`);
        return true;
    }

    // ラミー500：捨て札の card と、その上の札をまとめて取る
    takePile(seat, card) {
        const player = this.players[seat];
        const at = this.pile.indexOf(card);
        if (at < 0) return this.fail('その札は、捨て札にありません');
        const cards = this.pile.slice(at);
        const must = cards.length > 1 || this.stock.length === 0;
        if (must && !usableNow(card, [...player.hand, ...cards], this.table)) return this.fail('その札は、すぐに組に使えません');
        this.pile.length = at;
        player.hand = sortCards([...player.hand, ...cards], 'suit');
        this.known[seat].push(...cards);
        this.taken = cards.length === 1 ? card : null;
        this.must = must ? card : null;
        this.phase = 'play';
        this.emit({ type: 'draw', seat, from: 'discard', card, cards });
        this.log(cards.length === 1 ? `${player.name}：捨て札の${cardText(card)}を取りました` : `${player.name}：捨て札を${cardText(card)}から${cards.length}枚取りました`);
        return true;
    }

    ownCard(seat, card) {
        return isCard(card) && this.players[seat].hand.includes(card);
    }

    // 札を手札から取り除く
    release(seat, card) {
        this.players[seat].hand = this.players[seat].hand.filter(c => c !== card);
        this.known[seat] = this.known[seat].filter(c => c !== card);
        if (this.taken === card) this.taken = null;
        if (this.must === card) this.must = null;
    }

    mustFirst() {
        return this.fail(`先に、拾った${cardText(this.must)}を使います`);
    }

    // { type: 'meld', cards: [札…] }：手札の3枚以上を、組として場に出す
    meld(seat, { cards }) {
        const player = this.players[seat];
        if (!Array.isArray(cards) || !cards.every(c => this.ownCard(seat, c))) return this.fail('持っていない札です');
        const shape = meldShape(cards);
        if (!shape) return this.fail('その札は、組になりません');
        if (this.must && !cards.includes(this.must)) return this.mustFirst();
        if (this.five) this.laid[seat] += cards.reduce((sum, c) => sum + laidPoints(shape, c), 0);
        const meld = { id: `m${++this.meldSeq}`, owner: seat, ...shape };
        cards.forEach(c => this.release(seat, c));
        this.table.push(meld);
        this.emit({ type: 'meld', seat, meld: structuredClone(meld) });
        this.log(`${player.name}：${meldText(meld)}を出しました`);
        if (player.hand.length === 0) this.finishOut(seat);
        return true;
    }

    // { type: 'layoff', card, meld: 組の id }：場の組に、手札の札を足す
    layoff(seat, { card, meld: meldId }) {
        const player = this.players[seat];
        if (!this.ownCard(seat, card)) return this.fail('持っていない札です');
        const meld = this.table.find(m => m.id === meldId);
        if (!meld) return this.fail('その組はありません');
        const next = layoffInto(meld, card);
        if (!next) return this.fail('その札は、その組には足せません');
        if (this.must && card !== this.must) return this.mustFirst();
        if (this.five) this.laid[seat] += laidPoints(next, card);
        Object.assign(meld, next);
        this.release(seat, card);
        this.emit({ type: 'layoff', seat, card, meldId, meld: structuredClone(meld) });
        this.log(`${player.name}：${cardText(card)}を足しました`);
        if (player.hand.length === 0) this.finishOut(seat);
        return true;
    }

    // { type: 'discard', card }：札を1枚捨てて、番を終える
    discard(seat, { card }) {
        const player = this.players[seat];
        if (!this.ownCard(seat, card)) return this.fail('持っていない札です');
        if (this.must) return this.mustFirst();
        if (card === this.taken && player.hand.length > 1) return this.fail('取った捨て札は、その番には捨てられません');
        this.release(seat, card);
        this.pile.push(card);
        this.thrown[seat].push(card);
        this.emit({ type: 'discard', seat, card });
        this.log(`${player.name}：${cardText(card)}を捨てました`);
        if (player.hand.length === 0) this.finishOut(seat);
        else if (this.stock.length === 0 && !(this.five && this.nextCanTake(seat))) this.finishRound(null);
        else this.nextTurn(seat);
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        const deck = shuffle([...DECK], this.random);
        const size = (this.five ? HAND_SIZES_500 : HAND_SIZES)[this.players.length];
        this.laid = this.players.map(() => 0);
        this.must = null;
        this.players.forEach(p => { p.hand = []; });
        for (let i = 0; i < size; i++) this.players.forEach(p => p.hand.push(deck.pop()));
        this.players.forEach(p => { p.hand = sortCards(p.hand, 'suit'); });
        this.pile = [deck.pop()];
        this.stock = deck;
        this.taken = null;
        this.known = this.players.map(() => []);
        this.thrown = this.players.map(() => []);
        this.table = [];
        this.meldSeq = 0;
        this.starter = (this.round - 1) % this.players.length;
        this.turn = this.starter;
        this.phase = 'draw';
        this.log(`第${this.round}ラウンド`);
        this.emit({ type: 'deal', round: this.round, hands: this.hands() });
    }

    hands() {
        return this.players.map(p => [...p.hand]);
    }

    // ラミー500：山札がないとき、次の人が捨て札を取って使えるか
    nextCanTake(seat) {
        const next = (seat + 1) % this.players.length;
        return takeableCards(this.pile, this.players[next].hand, this.table, 0).length > 0;
    }

    nextTurn(seat) {
        this.turn = (seat + 1) % this.players.length;
        this.phase = 'draw';
        this.taken = null;
        this.emit({ type: 'turn', seat: this.turn });
    }

    // 手札がなくなって、上がった
    finishOut(seat) {
        this.finishRound(seat);
    }

    // ラウンドを終える：点を足し、決めた回数に着いていれば終わり、そうでなければ次のラウンドを配る
    finishRound(out) {
        if (this.five) return this.finishRound500(out);
        const left = this.players.map(p => handPoints(p.hand));
        const score = scoreRound(left, out);
        if (score.winner !== null) this.players[score.winner].score += score.points;
        this.emit({
            type: 'roundEnd', round: this.round, kind: out === null ? 'stock' : 'out', out, winner: score.winner, points: score.points,
            reveal: this.players.map(p => sortCards(p.hand, 'suit')), left, scores: this.players.map(p => p.score)
        });
        const who = score.winner === null ? '' : this.players[score.winner].name;
        this.log(score.winner === null
            ? `第${this.round}ラウンドは、山札がなくなって終わりました（点は動きません）`
            : out === null ? `第${this.round}ラウンド：山札がなくなって、${who}が${score.points}点`
                : `第${this.round}ラウンド：${who}が上がって${score.points}点`);
        if (this.round >= this.options.rounds) this.endGame();
        else this.deal();
    }

    // ラミー500：置いた札の点から、手札に残った札の点を引いて足す
    finishRound500(out) {
        const left = this.players.map(p => handPoints500(p.hand));
        const laid = [...this.laid];
        const deltas = laid.map((v, i) => v - left[i]);
        this.players.forEach((p, i) => { p.score += deltas[i]; });
        const scores = this.players.map(p => p.score);
        this.emit({
            type: 'roundEnd', round: this.round, kind: out === null ? 'stock' : 'out', out, winner: out, points: out === null ? 0 : deltas[out],
            reveal: this.players.map(p => sortCards(p.hand, 'suit')), left, laid, deltas, scores
        });
        this.log(`第${this.round}ラウンド${out === null ? '（山札がなくなって終わり）' : `（${this.players[out].name}の上がり）`}：${this.players.map((p, i) => `${p.name}${deltas[i] >= 0 ? '+' : ''}${deltas[i]}`).join('・')}`);
        const top = Math.max(...scores);
        const done = top >= TARGET_500 && scores.filter(s => s === top).length === 1;
        if (done || this.round >= MAX_ROUNDS_500) this.endGame();
        else this.deal();
        return true;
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
            turn: this.phase === 'end' ? null : this.turn,
            starter: this.starter,
            taken: this.taken,
            ...(this.five ? { rummy500: true, must: this.must } : {}),
            stockCount: this.stock.length,
            discard: [...this.pile],
            table: structuredClone(this.table),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, score: p.score,
                known: [...(this.known[p.id] ?? [])], thrown: [...(this.thrown[p.id] ?? [])],
                ...(this.five ? { laid: this.laid[p.id] ?? 0 } : {})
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
