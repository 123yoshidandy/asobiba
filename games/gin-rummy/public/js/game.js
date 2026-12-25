/**
 * ジンラミー（トランプの2人用ラミー）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・山札の並びはシードから決まる）
 *
 * カードは「数字＋マーク」の2文字（例：'AS'・'TD'・'7H'）。数字は A 2〜9 T J Q K（T は10）。マークは S♠・H♥・D♦・C♣。ジョーカーはなし（52枚）。
 * 席は 0 と 1 の2人。
 *
 * ルール
 * - 各自に10枚を配り、1枚を表にして捨て札の始まり（上札）とし、残り（31枚）を山札にする。配る人は1ハンドごとに交代する
 * - 組（メルド）：同じ数字の3〜4枚（セット）、同じマークで数字が続く3枚以上（ラン。A は1だけ。K→A とは続かない）
 * - 組に入らない札がデッドウッド。点は A=1・2〜10=その数・J Q K=10。手札を組に分けるときは、デッドウッドが最も少なくなる分け方で数える
 * - はじめだけ：配る人でない人が、上札を取るかパスする。パスしたら配る人が、上札を取るかパスする。2人ともパスしたら、配る人でない人が山札から引いて始める
 * - 自分の番：①山札から1枚引く、または、捨て札の一番上を取る → ②1枚を捨てる（番を終える）。捨て札から取った札は、その番には捨てられない
 * - ノック：引いたあと、1枚を捨てたときの残り10枚のデッドウッドが10点以下なら、その札を捨てて「ノック」できる。0点なら「ジン」
 * - ノックされた相手は、ノックした人の組に自分の札を足して（レイオフ）デッドウッドを減らせる（ジンのときはできない）。
 *   足せるのは、セットの4枚目と、ランの両端に続く札。手札のどの札でもよい（組に入っていた札を足すと、残りのデッドウッドは数え直す）
 * - 点：ノックした人のデッドウッドが、相手の（レイオフしたあとの）デッドウッドより少なければ、その差の点をもらう。
 *   ジンなら、相手のデッドウッドの点に、ジンのボーナス 25点を足す。
 *   相手のデッドウッドが、ノックした人以下なら「アンダーカット」：相手が、その差の点に、アンダーカットのボーナス 25点を足してもらう
 * - 山札が2枚になったとき、引いた人がノックせずに捨てたら、そのハンドは流れる（点は動かない）
 * - 先に目標の点（50・100・150）に着いた人の勝ち
 *
 * 細かい所で決めたこと
 * - ゲームの終わりのボーナス（ゲームボーナス・ボックスのボーナス）は付けない
 * - ビッグジン（11枚が全部組になる）は、特別扱いせず、1枚を捨てるふつうのジンとして数える
 * - ノックした人の組の分け方は、デッドウッドが最も少なくなるものから、相手がレイオフしにくいものを自動で選ぶ
 * - レイオフが1枚もできないときは、自動で点を数える
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
export const HAND_SIZE = 10;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANK_CHARS = 'A23456789TJQK';
export const DECK = SUITS.flatMap(s => [...RANK_CHARS].map(r => r + s));
export const TARGET_CHOICES = [50, 100, 150];
export const DEFAULT_TARGET = 100;
export const KNOCK_MAX = 10;        // ノックできるデッドウッドの上限
export const GIN_BONUS = 25;        // ジンのボーナス
export const UNDERCUT_BONUS = 25;   // アンダーカットのボーナス
export const VOID_STOCK = 2;        // 山札がこの枚数になって、捨てて番を終えたら、そのハンドは流れる
const MAX_LOGS = 400;
const MAX_EVENTS = 150;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { draw: ['from'], pass: [], discard: ['card'], knock: ['card'], layoff: ['card', 'meld'], done: [] };

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };

export const suitOf = (card) => card[1];
export const rankOf = (card) => RANK_CHARS.indexOf(card[0]) + 1; // A=1 … K=13
export const rankLabel = (card) => (card[0] === 'T' ? '10' : card[0]);
export const cardText = (card) => `${SUIT_MARKS[card[1]]}${rankLabel(card)}`;
const isCard = (card) => typeof card === 'string' && DECK.includes(card);

// 札の点（A=1、2〜10はその数、J・Q・K=10）
export const cardPoints = (card) => Math.min(10, rankOf(card));
export const handPoints = (cards) => cards.reduce((sum, c) => sum + cardPoints(c), 0);

// 手札の並び：数字順（同じ数字はマークの順）か、マーク順（同じマークは数字の順）
export function sortCards(cards, mode = 'rank') {
    const key = (c) => (mode === 'suit' ? [SUITS.indexOf(suitOf(c)), rankOf(c)] : [rankOf(c), SUITS.indexOf(suitOf(c))]);
    return [...cards].sort((a, b) => {
        const [a1, a2] = key(a);
        const [b1, b2] = key(b);
        return a1 - b1 || a2 - b2;
    });
}

export const normalizeTarget = (target) => (TARGET_CHOICES.includes(Number(target)) ? Number(target) : DEFAULT_TARGET);

// ---- 組の形 ----

/**
 * 札の集まりが組の形かを調べる。形でなければ null
 * 返す値：セット { type: 'set', rank, cards } か、ラン { type: 'run', suit, low, high, cards }（cards は、セットはマーク順・ランは数字順）
 */
export function meldShape(cards) {
    if (!Array.isArray(cards) || cards.length < 3 || cards.length > 13 || !cards.every(isCard) || new Set(cards).size !== cards.length) return null;
    const first = cards[0];
    if (cards.every(c => rankOf(c) === rankOf(first))) {
        if (cards.length > 4 || new Set(cards.map(suitOf)).size !== cards.length) return null;
        return { type: 'set', rank: rankOf(first), cards: sortCards(cards, 'suit') };
    }
    if (!cards.every(c => suitOf(c) === suitOf(first))) return null;
    const sorted = sortCards(cards, 'suit');
    for (let i = 1; i < sorted.length; i++) if (rankOf(sorted[i]) !== rankOf(sorted[i - 1]) + 1) return null;
    return { type: 'run', suit: suitOf(first), low: rankOf(sorted[0]), high: rankOf(sorted.at(-1)), cards: sorted };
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
        const ranks = cards.filter(c => suitOf(c) === suit).map(rankOf).sort((a, b) => a - b);
        for (let start = 0; start < ranks.length; start++) {
            let end = start;
            while (end + 1 < ranks.length && ranks[end + 1] === ranks[end] + 1) end++;
            for (let to = start + 2; to <= end; to++) {
                found.push(ranks.slice(start, to + 1).map(r => RANK_CHARS[r - 1] + suit));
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

/**
 * 手札を組に分ける。デッドウッドが最も少ない分け方を返す { melds: [[札]], deadwood: [札], points }
 * all を渡すと、最小の分け方をすべて挙げる（配列）
 */
function searchArrangements(cards, all) {
    const n = cards.length;
    const index = new Map(cards.map((c, i) => [c, i]));
    const pts = cards.map(cardPoints);
    const byLow = Array.from({ length: n }, () => []);
    for (const meld of findMelds(cards)) {
        const ids = meld.map(c => index.get(c));
        byLow[Math.min(...ids)].push({ mask: ids.reduce((m, i) => m | (1 << i), 0), meld });
    }
    let best = Infinity;
    let found = [];
    const chosen = [];
    const dfs = (i, used, dead) => {
        if (dead > best || (dead === best && !all)) return;
        if (i === n) {
            if (dead < best) {
                best = dead;
                found = [];
            }
            found.push({ melds: [...chosen], used });
            return;
        }
        if (used & (1 << i)) return dfs(i + 1, used, dead);
        for (const { mask, meld } of byLow[i]) {
            if (mask & used) continue;
            chosen.push(meld);
            dfs(i + 1, used | mask, dead);
            chosen.pop();
        }
        dfs(i + 1, used, dead + pts[i]);
    };
    dfs(0, 0, 0);
    return found.map(({ melds, used }) => ({
        melds,
        deadwood: cards.filter((_, i) => !(used & (1 << i))),
        points: best
    }));
}

const keyOf = (cards) => cards.map(c => DECK.indexOf(c)).sort((a, b) => a - b).join(',');

export function bestArrangement(cards) {
    const key = keyOf(cards);
    let hit = arrangementCache.get(key);
    if (!hit) {
        // 並びをそろえて探す（同点の分け方が、先に呼んだときの札の順で変わらないように）
        hit = searchArrangements(sortCards(cards, 'suit'), false)[0];
        if (arrangementCache.size >= CACHE_MAX) arrangementCache.clear();
        arrangementCache.set(key, hit);
    }
    return { melds: hit.melds.map(m => [...m]), deadwood: [...hit.deadwood], points: hit.points };
}

// 手札のデッドウッドの点（組に分けたときの最小）
export const deadwoodOf = (cards) => bestArrangement(cards).points;

// ---- レイオフ ----

// 組 meld に、札 card を足せるか
export function canLayoff(meld, card) {
    if (!isCard(card) || meld.cards.includes(card)) return false;
    if (meld.type === 'set') return meld.cards.length < 4 && rankOf(card) === meld.rank && !meld.cards.some(c => suitOf(c) === suitOf(card));
    return suitOf(card) === meld.suit && (rankOf(card) === meld.high + 1 || rankOf(card) === meld.low - 1);
}

// 組に札を足した形を返す（足せなければ null）
export function layoffInto(meld, card) {
    return canLayoff(meld, card) ? meldShape([...meld.cards, card]) : null;
}

// meldCards（札の配列の配列）に、相手がレイオフできる札の数（hand に持っていない札のうち）
function exposure(melds, hand) {
    const shapes = melds.map(meldShape);
    return DECK.filter(c => !hand.includes(c) && shapes.some(m => canLayoff(m, c))).length;
}

// ノックした人の組の分け方：デッドウッドが最小のうち、相手がレイオフしにくいもの
export function knockerArrangement(hand) {
    const all = searchArrangements(hand, true);
    let best = all[0];
    let bestScore = Infinity;
    for (const arrangement of all) {
        const score = exposure(arrangement.melds, hand);
        if (score < bestScore) {
            best = arrangement;
            bestScore = score;
        }
    }
    return { melds: best.melds.map(m => [...m]), deadwood: [...best.deadwood], points: best.points };
}

// 手札のどの札かを足せる（場の組と手札から）かを、札ごとに返す { card, meld }[]
export function layoffMoves(melds, hand) {
    const moves = [];
    for (const card of hand) for (const meld of melds) if (canLayoff(meld, card)) moves.push({ card, meld: meld.id });
    return moves;
}

/**
 * ノックの点を計算する（Game の外でも使えるように分けてある）
 * knockDW：ノックした人のデッドウッド、defDW：相手の（レイオフ後の）デッドウッド
 * 返す値：{ kind: 'knock' | 'gin' | 'undercut', winner: 'knocker' | 'defender', points }
 */
export function scoreKnock(knockDW, defDW) {
    if (defDW <= knockDW) return { kind: 'undercut', winner: 'defender', points: knockDW - defDW + UNDERCUT_BONUS };
    if (knockDW === 0) return { kind: 'gin', winner: 'knocker', points: defDW + GIN_BONUS };
    return { kind: 'knock', winner: 'knocker', points: defDW - knockDW };
}

export const meldText = (meld) => (meld.type === 'set' ? `同じ数字（${rankLabel(meld.cards[0])}）` : `${SUIT_MARKS[meld.suit]}の連番`);

// オクラホマ：最初の上札の点がノックの上限（A はジンのみ）。上札がスペードのハンドは、点が2倍
export const knockLimit = (upcard) => (rankOf(upcard) === 1 ? 0 : cardPoints(upcard));

export const HOLLYWOOD_GAMES = 3;

export default class Game {
    // players: [{ name, isCPU }]（2人）、options: { seed, target, cpuLevel }
    constructor(players, options = {}) {
        if (players.length !== 2) throw new Error('人数は2人です');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target) };
        // オンライン対戦の CPU の強さ（ルールには関わらない。保存して、読み込んだあとも同じ強さで続ける）
        if (typeof options.cpuLevel === 'string') this.options.cpuLevel = options.cpuLevel;
        if (options.oklahoma === true) this.options.oklahoma = true;
        if (options.hollywood === true) this.options.hollywood = true;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], score: 0
        }));
        // ハリウッド式：3本の勝負（games）と、各自が勝ったハンドの数
        if (this.options.hollywood) {
            this.games = Array.from({ length: HOLLYWOOD_GAMES }, () => ({ scores: [0, 0], winner: null }));
            this.handsWon = [0, 0];
        }
        this.round = 0;
        this.phase = 'draw';         // draw：引く（はじめは取るかパス） / discard：捨てる・ノック / layoff：レイオフ / end：終わり
        this.turn = 0;
        this.dealer = 0;
        this.offer = 0;              // はじめの上札：1 配る人でない人の番、2 配る人の番、3 2人ともパス（山札から引く）、0 ふつうの番
        this.stock = [];             // 山札（上は末尾）
        this.pile = [];              // 捨て札（一番上は末尾）
        this.upcard = null;          // このハンドの最初の上札
        this.passed = [];            // 上札をパスした席
        this.taken = null;           // この番に捨て札から取った札（その番は捨てられない）
        this.known = [];             // 捨て札から取って、まだ手札にある札（相手が知っている）
        this.thrown = [];            // 各自がこのハンドに捨てた札
        this.show = null;            // ノックされたあとの場：{ knocker, gin, melds, deadwood, layoffs }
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

    // このハンドのノックの上限と、点の倍率
    knockMax() {
        return this.options.oklahoma ? knockLimit(this.upcard) : KNOCK_MAX;
    }

    multiplier() {
        return this.options.oklahoma && suitOf(this.upcard) === 'S' ? 2 : 1;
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
        const handlers = { draw: { draw: this.draw, pass: this.pass }, discard: { discard: this.discard, knock: this.knock }, layoff: { layoff: this.layoff, done: this.done } };
        const handler = handlers[this.phase]?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
            return this.fail(this.phase === 'draw' ? 'まず、山札か捨て札から取ります' : this.phase === 'discard' ? '1枚捨てます' : '今はその操作はできません');
        }
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => {
            if (command[key] !== undefined) recorded[key] = command[key];
        });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'draw', from: 'stock' | 'discard' }
    draw(seat, { from }) {
        const player = this.players[seat];
        if (from === 'discard') {
            if (this.offer === 3) return this.fail('2人ともパスしたので、山札から引きます');
            const top = this.pile.at(-1);
            if (top === undefined) return this.fail('捨て札がありません');
            this.pile.pop();
            player.hand = sortCards([...player.hand, top], 'suit');
            this.known[seat].push(top);
            this.taken = top;
            this.offer = 0;
            this.phase = 'discard';
            this.emit({ type: 'draw', seat, from, card: top });
            this.log(`${player.name}：捨て札の${cardText(top)}を取りました`);
            return true;
        }
        if (from !== 'stock') return this.fail('取る場所が正しくありません');
        if (this.offer === 1 || this.offer === 2) return this.fail('はじめの上札を、取るかパスします');
        const card = this.stock.pop();
        player.hand = sortCards([...player.hand, card], 'suit');
        this.taken = null;
        this.offer = 0;
        this.phase = 'discard';
        this.emit({ type: 'draw', seat, from, card });
        this.log(`${player.name}：山札から引きました`);
        return true;
    }

    // { type: 'pass' }：はじめの上札を取らない
    pass(seat) {
        if (this.offer !== 1 && this.offer !== 2) return this.fail('今はパスできません');
        this.passed.push(seat);
        this.log(`${this.players[seat].name}：上札をパスしました`);
        this.turn = 1 - seat;
        this.offer = this.offer === 1 ? 2 : 3;
        this.emit({ type: 'pass', seat });
        return true;
    }

    ownCard(seat, card) {
        return isCard(card) && this.players[seat].hand.includes(card);
    }

    // 札を手札から取り除く
    release(seat, card) {
        this.players[seat].hand = this.players[seat].hand.filter(c => c !== card);
        this.known[seat] = this.known[seat].filter(c => c !== card);
    }

    // { type: 'discard', card }：札を1枚捨てて、番を終える
    discard(seat, { card }) {
        const player = this.players[seat];
        if (!this.ownCard(seat, card)) return this.fail('持っていない札です');
        if (card === this.taken) return this.fail('取った捨て札は、その番には捨てられません');
        this.release(seat, card);
        this.pile.push(card);
        this.thrown[seat].push(card);
        this.emit({ type: 'discard', seat, card });
        this.log(`${player.name}：${cardText(card)}を捨てました`);
        if (this.stock.length <= VOID_STOCK) this.finishVoid();
        else this.nextTurn(seat);
        return true;
    }

    // { type: 'knock', card }：札を1枚捨てて、ノックする（残りのデッドウッドが10点以下のとき）。0点ならジン
    knock(seat, { card }) {
        const player = this.players[seat];
        if (!this.ownCard(seat, card)) return this.fail('持っていない札です');
        if (card === this.taken) return this.fail('取った捨て札は、その番には捨てられません');
        const rest = player.hand.filter(c => c !== card);
        const points = deadwoodOf(rest);
        const limit = this.knockMax();
        if (points > limit) return this.fail(limit === 0 ? 'このハンドは、ジンのときだけノックできます' : `デッドウッドが${limit}点を超えているので、ノックできません`);
        this.release(seat, card);
        this.pile.push(card);
        this.thrown[seat].push(card);
        const gin = points === 0;
        const arranged = knockerArrangement(rest);
        this.show = {
            knocker: seat,
            gin,
            melds: arranged.melds.map((cards, i) => ({ id: `k${i + 1}`, ...meldShape(cards) })),
            deadwood: sortCards(arranged.deadwood),
            layoffs: []
        };
        this.emit({ type: 'knock', seat, card, gin, show: structuredClone(this.show) });
        this.log(`${player.name}：${cardText(card)}を捨てて、${gin ? 'ジン' : 'ノック'}しました（デッドウッド ${points}点）`);
        const defender = 1 - seat;
        if (gin || layoffMoves(this.show.melds, this.players[defender].hand).length === 0) {
            this.finishHand();
            return true;
        }
        this.phase = 'layoff';
        this.turn = defender;
        this.emit({ type: 'turn', seat: defender });
        return true;
    }

    // { type: 'layoff', card, meld: 組の id }：ノックした人の組に、手札の札を足す
    layoff(seat, { card, meld: meldId }) {
        if (!this.ownCard(seat, card)) return this.fail('持っていない札です');
        const meld = this.show.melds.find(m => m.id === meldId);
        if (!meld) return this.fail('その組はありません');
        const next = layoffInto(meld, card);
        if (!next) return this.fail('その札は、その組には足せません');
        Object.assign(meld, next);
        this.release(seat, card);
        this.show.layoffs.push({ seat, card, meld: meldId });
        this.emit({ type: 'layoff', seat, card, meldId, meld: structuredClone(meld) });
        this.log(`${this.players[seat].name}：${cardText(card)}を足しました`);
        if (layoffMoves(this.show.melds, this.players[seat].hand).length === 0) this.finishHand();
        return true;
    }

    // { type: 'done' }：レイオフを終える
    done() {
        this.finishHand();
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => { p.hand = []; });
        for (let i = 0; i < HAND_SIZE; i++) this.players.forEach(p => p.hand.push(deck.pop()));
        this.players.forEach(p => { p.hand = sortCards(p.hand, 'suit'); });
        this.pile = [deck.pop()];
        this.upcard = this.pile[0];
        this.stock = deck;
        this.passed = [];
        this.taken = null;
        this.known = this.players.map(() => []);
        this.thrown = this.players.map(() => []);
        this.show = null;
        this.dealer = this.round % 2;          // 1ハンド目は席1が配る（席0が先に動く）
        this.turn = 1 - this.dealer;
        this.offer = 1;
        this.phase = 'draw';
        const limit = this.knockMax();
        this.log(this.options.oklahoma
            ? `第${this.round}ハンド：上札は${cardText(this.upcard)}。${limit === 0 ? 'ジンのみ' : `ノックは${limit}点まで`}${this.multiplier() === 2 ? '、点は2倍' : ''}`
            : `第${this.round}ハンド`);
        this.emit({ type: 'deal', round: this.round, hands: this.hands() });
    }

    hands() {
        return this.players.map(p => [...p.hand]);
    }

    nextTurn(seat) {
        this.turn = 1 - seat;
        this.phase = 'draw';
        this.taken = null;
        this.emit({ type: 'turn', seat: this.turn });
    }

    // 山札が尽きて、ハンドが流れた
    finishVoid() {
        this.finish({ kind: 'draw', knocker: null, winner: null, points: 0, knockDW: null, defDW: null });
    }

    // ノックのあと、点を数える
    finishHand() {
        const knocker = this.show.knocker;
        const defender = 1 - knocker;
        const knockDW = handPoints(this.show.deadwood);
        const defDW = deadwoodOf(this.players[defender].hand);
        const score = scoreKnock(knockDW, defDW);
        this.finish({
            kind: score.kind, knocker, winner: score.winner === 'knocker' ? knocker : defender, points: score.points, knockDW, defDW
        });
    }

    // ハンドを終える：点を足し、目標に着いていれば終わり、そうでなければ次のハンドを配る
    finish({ kind, knocker, winner, points: base, knockDW, defDW }) {
        const points = base * this.multiplier();
        const reveal = this.players.map(p => {
            if (this.show && p.id === this.show.knocker) {
                return { melds: this.show.melds.map(m => [...m.cards]), deadwood: [...this.show.deadwood], points: knockDW };
            }
            const arranged = bestArrangement(p.hand);
            return { melds: arranged.melds, deadwood: sortCards(arranged.deadwood), points: arranged.points };
        });
        if (winner !== null) this.players[winner].score += points;
        // ハリウッド式：n 回目の勝ちは、1〜n 本目（最大3本）に入る。終わった勝負には足さない
        const added = [];
        if (winner !== null && this.options.hollywood) {
            const count = Math.min(HOLLYWOOD_GAMES, ++this.handsWon[winner]);
            this.games.slice(0, count).forEach((g, i) => {
                if (g.winner !== null) return;
                g.scores[winner] += points;
                added.push(i);
                if (g.scores[winner] >= this.options.target) g.winner = winner;
            });
        }
        const result = {
            type: 'roundEnd', round: this.round, kind, knocker, winner, points, knockDW, defDW, reveal,
            scores: this.players.map(p => p.score),
            ...(winner !== null && this.multiplier() === 2 ? { doubled: true } : {}),
            ...(this.options.hollywood ? { games: structuredClone(this.games), added } : {})
        };
        this.emit(result);
        const text = { knock: 'ノック', gin: 'ジン', undercut: 'アンダーカット' }[kind];
        this.log(winner === null
            ? `第${this.round}ハンドは流れました`
            : `第${this.round}ハンド：${this.players[winner].name}が${text}で${points}点（デッドウッド ${knockDW}対${defDW}）`);
        const over = this.options.hollywood ? this.games.every(g => g.winner !== null)
            : winner !== null && this.players[winner].score >= this.options.target;
        if (over) this.endGame();
        else this.deal();
    }

    endGame() {
        this.phase = 'end';
        // ハリウッド式は、取った勝負の数で決める
        const value = (p) => (this.options.hollywood ? this.games.filter(g => g.winner === p.id).length : p.score);
        const best = Math.max(...this.players.map(value));
        this.winners = this.players.filter(p => value(p) === best).map(p => p.id);
        this.emit({ type: 'end', winners: [...this.winners], scores: this.players.map(p => p.score), ...(this.options.hollywood ? { games: structuredClone(this.games) } : {}) });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            target: this.options.target,
            ...(this.options.oklahoma ? { knockMax: this.knockMax(), multiplier: this.multiplier() } : {}),
            ...(this.options.hollywood ? { games: structuredClone(this.games) } : {}),
            turn: this.turn,
            dealer: this.dealer,
            offer: this.offer,
            taken: this.taken,
            upcard: this.upcard,
            passed: [...this.passed],
            stockCount: this.stock.length,
            discard: [...this.pile],
            show: structuredClone(this.show),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, score: p.score,
                known: [...(this.known[p.id] ?? [])], thrown: [...(this.thrown[p.id] ?? [])]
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
