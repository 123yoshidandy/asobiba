/**
 * ビッグツー（大老二）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「数字＋マーク」の2文字（例：'3D'・'TS'・'2H'）。T は10。マークは D♦・C♣・H♥・S♠（この順に強い）
 *
 * ルール
 * - 2〜4人。52枚を切り、1人13枚ずつ配る（2・3人のとき、残った札は伏せたまま使わない）
 * - 数字の強さは 3 < 4 < … < K < A < 2。同じ数字は ♦ < ♣ < ♥ < ♠
 * - 配られた中でいちばん弱い札（4人なら必ず ♦3）を持つ人が始める。最初の出し方は、その札を含める
 * - 出せるのは、1枚・2枚（同じ数字）・3枚（同じ数字）・5枚の役。場と同じ枚数で、より強いものを出す
 *   5枚の役は、弱い順にストレート < フラッシュ < フルハウス < フォーカード（4枚＋1枚） < ストレートフラッシュ
 * - 出せない・出したくないときはパス。パスをしても、次に番が回ってきたら出せる。ほかの全員が続けてパスしたら場を流し、
 *   最後に出した人が好きな形から始める
 * - だれかが手札を出しきったら、その局は終わり。ほかの人は残り枚数が失点（10〜12枚は2倍、13枚は3倍）
 * - 局数（1・3・5）が終わったとき、失点の合計がいちばん少ない人が勝ち（同点なら全員）
 *
 * 遊び方（options.tienlen）：ベトナムのティエンレン
 * - 数字の強さは同じ（3 が最弱、2 が最強）。マークは ♠ < ♣ < ♦ < ♥
 * - 出せるのは、1枚・同じ数字の2〜4枚・階段（3枚以上の続き番号。2は入れない）・連続ペア（3組以上の続き番号のペア。2は入れない）
 * - 場と同じ形・同じ枚数で、いちばん強い札が上回るものを出す
 * - 2を切る：2の1枚は、4枚そろいか3組の連続ペアで切れる。2のペアは4組、2の3枚は5組の連続ペアで切れる。切ったあとは、同じ形の上の手で返せる
 * - パスした人は、場が流れるまで出せない（切る手も同じ）
 * - 1局目は、配られた中でいちばん弱い札（4人なら ♠3）を持つ人が、その札を含めて始める。2局目からは、前の局で上がった人が好きな形から始める
 * - だれかが出しきったら局が終わり、ほかの人は残り枚数がそのまま失点（倍はない）
 *
 * 細かい所で決めたこと
 * - ストレートは、強さの順に5つ続く数字（3-4-5-6-7 が最も弱く、J-Q-K-A-2 が最も強い）。A-2-3-4-5 のような回り込みはない
 * - ストレート・ストレートフラッシュは、いちばん強い札（数字、次にマーク）で比べる
 * - フラッシュは、強い札から順に数字を比べ、すべて同じならいちばん強い札のマークで比べる
 * - フルハウスは3枚の数字、フォーカードは4枚の数字で比べる
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const SUITS = ['D', 'C', 'H', 'S'];    // 弱い順
export const RANKS = ['3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A', '2'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const HAND_SIZE = 13;
export const ROUND_CHOICES = [1, 3, 5];
export const DEFAULT_ROUNDS = 3;
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['cards'], pass: [] };

export const SUIT_MARKS = { D: '♦', C: '♣', H: '♥', S: '♠' };
export const rankOf = (card) => RANKS.indexOf(card[0]);   // 0（3）〜12（2）
export const suitOf = (card) => card[1];
export const powerOf = (card) => rankOf(card) * 4 + SUITS.indexOf(card[1]);   // 1枚の強さ（0〜51）
export const rankLabel = (card) => (card[0] === 'T' ? '10' : card[0]);
export const rankText = (rank) => (RANKS[rank] === 'T' ? '10' : RANKS[rank]);
export const cardText = (card) => `${SUIT_MARKS[card[1]]}${rankLabel(card)}`;

export const sortCards = (cards) => [...cards].sort((a, b) => powerOf(a) - powerOf(b));
// マーク順（同じマークの中は数字の順）。画面の並べ替えに使う
export const sortBySuit = (cards) => [...cards].sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankOf(a) - rankOf(b));

export const normalizeRounds = (rounds) => (ROUND_CHOICES.includes(Number(rounds)) ? Number(rounds) : DEFAULT_ROUNDS);

// ---- 役 ----

export const KIND_NAMES = {
    single: '1枚', pair: 'ペア', triple: '3枚', straight: 'ストレート', flush: 'フラッシュ',
    fullhouse: 'フルハウス', four: 'フォーカード', straightflush: 'ストレートフラッシュ',
    quad: '4枚', run: '階段', pairrun: '連続ペア'     // ティエンレンだけの形
};
// 5枚の役の強さの順
export const FIVE_ORDER = ['straight', 'flush', 'fullhouse', 'four', 'straightflush'];

/**
 * 札の組が、出せる形かを調べる。形でなければ null
 * 返す値：{ kind, count, level（5枚の役の段。ほかは0）, key（同じ役どうしを比べる値）, cards（弱い順） }
 */
export function analyzePlay(cards) {
    if (!Array.isArray(cards) || cards.length === 0 || cards.length > 5 || !cards.every(c => DECK.includes(c)) || new Set(cards).size !== cards.length) return null;
    const sorted = sortCards(cards);
    const n = sorted.length;
    const top = powerOf(sorted[n - 1]);
    const make = (kind, key, level = 0) => ({ kind, count: n, level, key, cards: sorted });
    const sameRank = sorted.every(c => rankOf(c) === rankOf(sorted[0]));
    if (n === 1) return make('single', top);
    if (n === 2) return sameRank ? make('pair', top) : null;
    if (n === 3) return sameRank ? make('triple', top) : null;
    if (n !== 5) return null;

    const ranks = sorted.map(rankOf);
    const straight = ranks.every((r, i) => i === 0 || r === ranks[i - 1] + 1);
    const flush = sorted.every(c => suitOf(c) === suitOf(sorted[0]));
    const five = (kind, key) => make(kind, key, FIVE_ORDER.indexOf(kind) + 1);
    if (straight && flush) return five('straightflush', top);
    const counts = new Map();
    ranks.forEach(r => counts.set(r, (counts.get(r) ?? 0) + 1));
    const four = [...counts].find(([, c]) => c === 4);
    if (four) return five('four', four[0]);
    const three = [...counts].find(([, c]) => c === 3);
    if (three && counts.size === 2) return five('fullhouse', three[0]);
    // フラッシュ：強い数字から順に13進で並べ、最後にマーク
    if (flush) return five('flush', [...ranks].reverse().reduce((v, r) => v * 13 + r, 0) * 4 + SUITS.indexOf(suitOf(sorted[0])));
    if (straight) return five('straight', top);
    return null;
}

// play が field に勝つか（field が null なら、どんな形でも出せる）
export function beats(play, field) {
    if (!play) return false;
    if (!field) return true;
    if (play.count !== field.count) return false;
    return play.level !== field.level ? play.level > field.level : play.key > field.key;
}

export const shapeText = (play) => KIND_NAMES[play.kind];
// 長さが決まらない形（階段・連続ペア）は、枚数を添える
export const shapeLabel = (play) => (play.kind === 'run' || play.kind === 'pairrun' ? `${play.count}枚の${shapeText(play)}` : shapeText(play));

// 出せない理由を返す（出せるなら null）。must は、最初の出し方に含める札
export function whyNot(play, field, must = null) {
    if (!play) return 'その組み合わせは役になりません';
    if (must && !play.cards.includes(must)) return `最初は ${cardText(must)} を含めて出します`;
    if (!field) return null;
    if (play.count !== field.count) return `場と同じ${field.count}枚で出します`;
    if (beats(play, field)) return null;
    if (play.level !== field.level) return `場の${shapeText(field)}より弱い役です`;
    return `場の${shapeText(field)}より弱いです`;
}

// ---- 手札から出せる形を挙げる ----

function combos(cards, size, fn, start = 0, picked = []) {
    if (picked.length === size) return fn(picked);
    for (let i = start; i <= cards.length - (size - picked.length); i++) {
        picked.push(cards[i]);
        combos(cards, size, fn, i + 1, picked);
        picked.pop();
    }
    return undefined;
}

// 今出せる形をすべて挙げる
export function legalPlays(hand, field, must = null) {
    const cards = sortCards(hand);
    const plays = [];
    for (const size of field ? [field.count] : [1, 2, 3, 5]) {
        combos(cards, size, (picked) => {
            if (must && !picked.includes(must)) return;
            const play = analyzePlay(picked);
            if (play && beats(play, field)) plays.push(play);
        });
    }
    return plays;
}

// 今出せる形のどれかに入る札
export function usableCards(hand, field, must = null) {
    const usable = new Set();
    legalPlays(hand, field, must).forEach(play => play.cards.forEach(card => usable.add(card)));
    return usable;
}

// ---- ティエンレンの役 ----

export const TIEN_SUITS = ['S', 'C', 'D', 'H'];   // 弱い順
export const tienPower = (card) => rankOf(card) * 4 + TIEN_SUITS.indexOf(card[1]);
const TWO = 12;
const CHOP_PAIRS = { 1: 6, 2: 8, 3: 10 };         // 2 の枚数 → 切るのに要る連続ペアの枚数
const sortTien = (cards) => [...cards].sort((a, b) => tienPower(a) - tienPower(b));

export function analyzeTien(cards) {
    if (!Array.isArray(cards) || cards.length === 0 || cards.length > HAND_SIZE || !cards.every(c => DECK.includes(c)) || new Set(cards).size !== cards.length) return null;
    const sorted = sortTien(cards);
    const n = sorted.length;
    const ranks = sorted.map(rankOf);
    const make = (kind) => ({ kind, count: n, level: 0, key: tienPower(sorted[n - 1]), cards: sorted });
    if (ranks[0] === ranks[n - 1]) return n <= 4 ? make([null, 'single', 'pair', 'triple', 'quad'][n]) : null;
    if (ranks[n - 1] === TWO) return null;
    if (n >= 3 && ranks.every((r, i) => r === ranks[0] + i)) return make('run');
    if (n >= 6 && n % 2 === 0 && ranks.every((r, i) => r === ranks[0] + (i >> 1))) return make('pairrun');
    return null;
}

// 2 を切る手か
export function chops(play, field) {
    if (!play || !field || !field.cards.every(c => rankOf(c) === TWO)) return false;
    if (field.count === 1 && play.kind === 'quad') return true;
    return play.kind === 'pairrun' && play.count === CHOP_PAIRS[field.count];
}

export function beatsTien(play, field) {
    if (!play) return false;
    if (!field) return true;
    if (play.kind === field.kind && play.count === field.count) return play.key > field.key;
    return chops(play, field);
}

export function whyNotTien(play, field, must = null) {
    if (!play) return 'その組み合わせは出せる形になりません';
    if (must && !play.cards.includes(must)) return `最初は ${cardText(must)} を含めて出します`;
    if (!field || beatsTien(play, field)) return null;
    if (play.kind !== field.kind || play.count !== field.count) return `場と同じ${shapeLabel(field)}で出します`;
    return `場の${shapeText(field)}より弱いです`;
}

export function legalTien(hand, field, must = null) {
    const byRank = RANKS.map(() => []);
    for (const card of sortTien(hand)) byRank[rankOf(card)].push(card);
    const plays = [];
    const add = (cards) => {
        if (must && !cards.includes(must)) return;
        const play = analyzeTien(cards);
        if (play && beatsTien(play, field)) plays.push(play);
    };
    for (const same of byRank) {
        for (let size = 1; size <= same.length; size++) combos(same, size, add);
    }
    // 階段と連続ペア：始めの数字から、各数字の取り方を重ねていく
    for (const [width, least] of [[1, 3], [2, 3]]) {
        for (let start = 0; start < TWO; start++) {
            let lines = [[]];
            for (let rank = start; rank < TWO && byRank[rank].length >= width; rank++) {
                const picks = [];
                combos(byRank[rank], width, (picked) => { picks.push([...picked]); });
                lines = lines.flatMap(line => picks.map(pick => [...line, ...pick]));
                if (rank - start + 1 >= least) lines.forEach(add);
            }
        }
    }
    return plays;
}

// 遊び方ごとの決まりの道具。opts は options かビュー（tienlen があればティエンレン）
const BIG_TWO = { analyze: analyzePlay, legal: legalPlays, why: whyNot, power: powerOf, sort: sortCards, sortBySuit, maxPick: 5 };
const TIEN = {
    analyze: analyzeTien, legal: legalTien, why: whyNotTien, power: tienPower, sort: sortTien, maxPick: HAND_SIZE,
    sortBySuit: (cards) => [...cards].sort((a, b) => TIEN_SUITS.indexOf(suitOf(a)) - TIEN_SUITS.indexOf(suitOf(b)) || rankOf(a) - rankOf(b))
};
export const rulesFor = (opts) => (opts?.tienlen ? TIEN : BIG_TWO);

// ---- 失点 ----

export const penaltyMultiplier = (count) => (count >= 13 ? 3 : count >= 10 ? 2 : 1);
export const penaltyOf = (count) => count * penaltyMultiplier(count);

// ---- ゲーム ----

export default class Game {
    // players: [{ name, isCPU }]（2〜4人）、options: { seed, rounds, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, rounds: normalizeRounds(options.rounds) };
        // オンライン対戦の CPU の強さ（ルールには関わらない。保存して、読み込んだあとも同じ強さで続ける）
        if (typeof options.cpuLevel === 'string') this.options.cpuLevel = options.cpuLevel;
        if (options.tienlen === true) this.options.tienlen = true;
        this.rules = rulesFor(this.options);
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], score: 0
        }));
        this.round = 0;
        this.phase = 'play';         // play：出す / end：終わり
        this.turn = null;
        this.field = null;           // 場の札（analyzePlay の形に seat を足したもの）
        this.opening = null;         // 最初の出し方に含める札（出したら null）
        this.passes = 0;             // 場の札が出てから続けたパスの数
        this.passed = [];            // ティエンレンで、この場ではもう出せない人
        this.played = [];            // この局で表になった札
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;         // 上限で前から捨てた行の数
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
        return this.phase === 'play' ? [this.turn] : [];
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return this.rules.legal(this.players[seat].hand, this.field, this.opening);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        if (!(command.type === 'play' ? this.play(playerId, command) : this.pass(playerId))) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'play', cards }：手番の人が札を出す
    play(seat, { cards }) {
        const player = this.players[seat];
        if (!Array.isArray(cards) || cards.length === 0 || new Set(cards).size !== cards.length) return this.fail('出す札を選んでください');
        if (!cards.every(c => player.hand.includes(c))) return this.fail('持っていない札です');
        const play = this.rules.analyze(cards);
        const why = this.rules.why(play, this.field, this.opening);
        if (why) return this.fail(why);

        player.hand = player.hand.filter(c => !cards.includes(c));
        this.played.push(...play.cards);
        this.field = { seat, ...play };
        this.opening = null;
        this.passes = 0;
        const out = player.hand.length === 0;
        if (!out) this.turn = this.nextSeat(seat);
        this.emit({ type: 'play', seat, cards: [...play.cards], shape: play.kind, out });
        this.log(`${player.name}：${play.cards.map(cardText).join(' ')}（${shapeText(play)}）`);
        if (out) this.finishRound(seat);
        return true;
    }

    // { type: 'pass' }：出さずに次の人へ。ほかの全員が続けてパスしたら場を流す
    pass(seat) {
        if (!this.field) return this.fail('場に札がないときは、パスできません');
        this.passes++;
        if (this.options.tienlen) this.passed.push(seat);
        this.turn = this.nextSeat(seat);
        this.emit({ type: 'pass', seat });
        this.log(`${this.players[seat].name}：パス`);
        const done = this.options.tienlen
            ? this.players.every(p => p.id === this.field.seat || this.passed.includes(p.id))
            : this.passes >= this.count - 1;
        if (done) this.flush();
        return true;
    }

    // 次に番が回る席（パスして出せない人は飛ばす）
    nextSeat(seat) {
        for (let k = 1; k <= this.count; k++) {
            const next = (seat + k) % this.count;
            if (!this.passed.includes(next)) return next;
        }
        return seat;
    }

    // ---- 進行 ----

    // leader：前の局で上がった人（ティエンレンは、2局目からその人が好きな形で始める）
    deal(leader = null) {
        this.round++;
        const deck = shuffle([...DECK], this.random);
        this.players.forEach((p, i) => { p.hand = this.rules.sort(deck.slice(i * HAND_SIZE, (i + 1) * HAND_SIZE)); });
        const free = this.options.tienlen && leader !== null;
        // 配られた中でいちばん弱い札の持ち主が始める
        const holder = this.players.reduce((best, p) => (this.rules.power(p.hand[0]) < this.rules.power(best.hand[0]) ? p : best));
        this.opening = free ? null : holder.hand[0];
        this.turn = free ? leader : holder.id;
        this.phase = 'play';
        this.field = null;
        this.passes = 0;
        this.passed = [];
        this.played = [];
        this.log(`第${this.round}局`);
        this.emit({ type: 'deal', round: this.round, hands: this.hands() });
        this.log(free ? `${this.players[leader].name}が、前の局で上がったので始めます` : `${holder.name}が ${cardText(this.opening)} を持っているので始めます`);
    }

    hands() {
        return this.players.map(p => [...p.hand]);
    }

    // 場を流す。最後に出した人から始める
    flush() {
        this.turn = this.field.seat;
        this.field = null;
        this.passes = 0;
        this.passed = [];
        this.emit({ type: 'flush', leader: this.turn });
    }

    // seat が出し切って、局が終わった
    finishRound(seat) {
        const delta = this.players.map(p => (this.options.tienlen ? p.hand.length : penaltyOf(p.hand.length)));
        this.players.forEach(p => { p.score += delta[p.id]; });
        const result = { round: this.round, winner: seat, delta, scores: this.players.map(p => p.score), hands: this.hands() };
        this.phase = 'between';
        this.field = null;
        this.passes = 0;
        this.turn = null;
        this.emit({ type: 'roundEnd', ...result });
        this.log(`第${this.round}局：${this.players[seat].name}が出しきりました。失点 `
            + this.players.filter(p => p.id !== seat).map(p => `${p.name} ${delta[p.id]}`).join('、'));
        if (this.round >= this.options.rounds) this.endGame();
        else this.deal(seat);
    }

    endGame() {
        this.phase = 'end';
        const best = Math.min(...this.players.map(p => p.score));
        this.winners = this.players.filter(p => p.score === best).map(p => p.id);
        this.emit({ type: 'end', winners: [...this.winners], scores: this.players.map(p => p.score) });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase === 'between' ? 'play' : this.phase,
            round: this.round,
            rounds: this.options.rounds,
            turn: this.turn,
            field: this.field ? { ...this.field, cards: [...this.field.cards] } : null,
            opening: this.opening,
            passes: this.passes,
            ...(this.options.tienlen ? { tienlen: true, passed: [...this.passed] } : {}),
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, score: p.score }))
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
