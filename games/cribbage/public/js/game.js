/**
 * クリベッジ（トランプの2〜4人用ゲーム）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・切り札の札はシードから決まる）
 *
 * カードは「数字＋マーク」の2文字（例：'AS'・'TD'・'7H'）。数字は A 2〜9 T J Q K（T は10）。マークは S♠・H♥・D♦・C♣。ジョーカーはなし（52枚）。
 * 席は 0 から。番号の順（次の席が左どなり）に回る。
 *
 * 3人と4人（下の2人の決まりと違う所）
 * - 3人：5枚ずつ配り、クリブにも1枚を直接配る。各自1枚をクリブに出す（手札4枚・クリブ4枚）。1人ずつの勝負
 * - 4人：向かい合う2人（席0と2・席1と3）が組で、点は組で合わせる。5枚ずつ配り、各自1枚をクリブに出す
 * - 親は左どなりへ移る。ペギングは親の左どなりから順に。出せない人は飛ばし、だれも出せなくなったら最後に出した人が1点。次の場は、その左どなりから
 * - ショウは親の左どなりから順に、親の手札は最後、そのあと親のクリブ
 * - 自分で数える遊び方の「相手に入る点」は、数えた人の左どなりに入る
 *
 * ルール
 * - 各自に6枚を配る。配る人（親）は1ハンドごとに交代する。各自2枚を選んで「クリブ」（親の得点用の捨て札）に出し、手札は4枚にする
 * - 山札から1枚めくって「スターター」にする。スターターがジャックなら、親が2点（ヒールズ）
 * - ペギング（出し合い）：親でない人から、場の合計が31を超えないように、札を1枚ずつ交代で出す。札の点は A=1・2〜10=その数・J Q K=10。
 *   出した札で点が入る：合計が15で2点・31で2点／直前の札と同じ数字でペア2点・3枚で6点・4枚で12点／直前の3枚以上が数字の連続（順不同）なら、その枚数の点（ラン）
 *   出せる札がない人はパス（ゴー）。2人とも出せなくなったら、最後に出した人が1点（31ちょうどのときは、すでに2点なので足さない）。場の札を流して、続きを出す
 *   最後の札を出した人は1点（ラスト）
 * - ショウ（数え合わせ）：親でない人の手札、親の手札、クリブの順に、手札4枚とスターターの5枚で点を数える
 *   15（合わせて15になる札の組み合わせ1つにつき2点）・ペア（2点）・ラン（3枚以上の連続。枚数分の点）・フラッシュ（手札4枚が同じマークで4点、スターターも同じマークなら5点。クリブは5枚そろったときだけ5点）・
 *   ジャック（手札のジャックが、スターターと同じマークなら1点）
 * - 目標の点（61か121）に先に着いた人の勝ち。点が入った瞬間に終わる（数える順番が大事）
 *
 * 細かい所で決めたこと
 * - 「ゴー」は自動で宣言する（出せない人は飛ばされる）。切る位置（カット）は山札からシードで決める
 * - ペギングの点の数え間違いはない（ゲームが数える）。ショウの点も、ふつうはゲームが数える
 *
 * 「自分で数える（マギンズ）」（options.muggins）
 * - ショウの点は、数える人が申告する（{ type: 'count', points }）。申告が済むまで、内訳と合計は出さない
 * - 少なく申告したら、申告した分だけが入り、数え落とした分は相手に入る
 * - 多く申告したら、正しい点だけが入り、超えた分が相手に入る
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const KEEP_SIZE = 4;
export const dealSize = (count) => (count === 2 ? 6 : 5);
// 点を合わせる組（4人は向かい合う2人。2人・3人は1人ずつ）
export const sideOf = (seat, count) => (count === 4 ? seat % 2 : seat);
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANK_CHARS = 'A23456789TJQK';
export const DECK = SUITS.flatMap(s => [...RANK_CHARS].map(r => r + s));
export const TARGET_CHOICES = [61, 121];
export const DEFAULT_TARGET = 121;
export const COUNT_LIMIT = 31;
const MAX_LOGS = 400;
const MAX_EVENTS = 150;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { crib: ['cards'], play: ['card'], count: ['points'], next: [] };
export const MAX_COUNT = 29; // 5枚で作れる点の最大

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };

export const suitOf = (card) => card[1];
export const rankOf = (card) => RANK_CHARS.indexOf(card[0]) + 1; // A=1 … K=13
export const rankLabel = (card) => (card[0] === 'T' ? '10' : card[0]);
export const cardText = (card) => `${SUIT_MARKS[card[1]]}${rankLabel(card)}`;
const isCard = (card) => typeof card === 'string' && DECK.includes(card);

// 札の点（A=1、2〜10はその数、J・Q・K=10）
export const cardValue = (card) => Math.min(10, rankOf(card));

// 手札の並び：数字順（同じ数字はマークの順）
export function sortCards(cards) {
    return [...cards].sort((a, b) => rankOf(a) - rankOf(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));
}

export const normalizeTarget = (target) => (TARGET_CHOICES.includes(Number(target)) ? Number(target) : DEFAULT_TARGET);

// ---- ペギング（出し合い）の点 ----

/**
 * 場の札（出した順。最後が今出した札）の点を数える
 * 返す値：{ count, items: [{ kind, points, n }], total }（kind は fifteen・thirty-one・pair・trips・quad・run）
 */
export function pegPoints(cards) {
    const count = cards.reduce((sum, c) => sum + cardValue(c), 0);
    const items = [];
    if (count === 15) items.push({ kind: 'fifteen', points: 2 });
    if (count === COUNT_LIMIT) items.push({ kind: 'thirty-one', points: 2 });
    // 同じ数字が続く枚数
    let same = 1;
    while (same < cards.length && rankOf(cards[cards.length - 1 - same]) === rankOf(cards.at(-1))) same++;
    if (same === 2) items.push({ kind: 'pair', points: 2, n: 2 });
    else if (same === 3) items.push({ kind: 'trips', points: 6, n: 3 });
    else if (same >= 4) items.push({ kind: 'quad', points: 12, n: 4 });
    // 直前の n 枚（長いほうから）が、数字の連続（順不同）
    for (let n = cards.length; n >= 3; n--) {
        const ranks = cards.slice(-n).map(rankOf);
        if (new Set(ranks).size === n && Math.max(...ranks) - Math.min(...ranks) === n - 1) {
            items.push({ kind: 'run', points: n, n });
            break;
        }
    }
    return { count, items, total: items.reduce((sum, item) => sum + item.points, 0) };
}

// ---- ショウ（数え合わせ）の点 ----

const subsets = (cards, min = 1) => {
    const found = [];
    for (let mask = 1; mask < (1 << cards.length); mask++) {
        const subset = cards.filter((_, i) => mask & (1 << i));
        if (subset.length >= min) found.push(subset);
    }
    return found;
};

/**
 * 手札4枚（cards）とスターターの点を数える。starter が null なら、手札だけで数える（フラッシュは4枚・ジャックは数えない）
 * crib を true にすると、クリブの数え方（フラッシュは5枚そろったときだけ）
 * 返す値：{ items: [{ kind, cards, points }], total }（kind は fifteen・pair・run・flush・nobs）
 */
export function scoreHand(cards, starter = null, { crib = false } = {}) {
    const all = starter ? [...cards, starter] : [...cards];
    const items = [];
    for (const subset of subsets(all, 2)) {
        if (subset.reduce((sum, c) => sum + cardValue(c), 0) === 15) items.push({ kind: 'fifteen', cards: subset, points: 2 });
    }
    for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
            if (rankOf(all[i]) === rankOf(all[j])) items.push({ kind: 'pair', cards: [all[i], all[j]], points: 2 });
        }
    }
    // ラン：5枚、4枚、3枚の順に探し、見つかった最も長いものだけ数える（同じ数字が重なれば、組み合わせの数だけ）
    for (let size = all.length; size >= 3; size--) {
        const runs = subsets(all, size).filter(s => s.length === size && isRun(s));
        if (runs.length > 0) {
            runs.forEach(s => items.push({ kind: 'run', cards: sortCards(s), points: size }));
            break;
        }
    }
    const sameSuit = cards.every(c => suitOf(c) === suitOf(cards[0]));
    if (sameSuit && starter && suitOf(starter) === suitOf(cards[0])) items.push({ kind: 'flush', cards: all, points: 5 });
    else if (sameSuit && !crib) items.push({ kind: 'flush', cards: [...cards], points: 4 });
    if (starter) {
        const jack = cards.find(c => c[0] === 'J' && suitOf(c) === suitOf(starter));
        if (jack) items.push({ kind: 'nobs', cards: [jack], points: 1 });
    }
    return { items, total: items.reduce((sum, item) => sum + item.points, 0) };
}

function isRun(cards) {
    const ranks = cards.map(rankOf);
    return new Set(ranks).size === ranks.length && Math.max(...ranks) - Math.min(...ranks) === ranks.length - 1;
}

export const KIND_TEXT = {
    fifteen: '15', 'thirty-one': '31', pair: 'ペア', trips: 'スリーカード', quad: 'フォーカード', run: 'ラン', flush: 'フラッシュ', nobs: 'ジャック'
};

// 数え合わせの内訳の文（記録に残す。点がなければ空）
export function breakdownText(items) {
    const kinds = ['fifteen', 'pair', 'run', 'flush', 'nobs'];
    return kinds.map(kind => {
        const found = items.filter(item => item.kind === kind);
        if (found.length === 0) return '';
        const points = found.reduce((sum, item) => sum + item.points, 0);
        return `${KIND_TEXT[kind]}${found.length > 1 ? `が${found.length}組` : ''}で${points}点`;
    }).filter(Boolean).join('・');
}

export default class Game {
    // players: [{ name, isCPU }]（2〜4人）、options: { seed, target, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('人数は2〜4人です');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target) };
        // オンライン対戦の CPU の強さ（ルールには関わらない。保存して、読み込んだあとも同じ強さで続ける）
        if (typeof options.cpuLevel === 'string') this.options.cpuLevel = options.cpuLevel;
        if (options.muggins === true) this.options.muggins = true; // ないもの（古い保存）は、ゲームが数える
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], kept: [], score: 0, back: 0, played: []
        }));
        this.round = 0;
        this.phase = 'crib';         // crib：クリブに出す / play：ペギング / show：数え合わせ / end：終わり
        this.dealer = Math.floor(this.random() * this.players.length);   // 1ハンド目の親（あとは左どなりへ）
        this.turn = null;
        this.deck = [];
        this.crib = [];
        this.thrown = this.players.map(() => []);      // 各自がクリブに出した札
        this.cribDone = this.players.map(() => false);
        this.starter = null;
        this.count = 0;              // 場の合計
        this.sequence = [];          // 今の場の札 [{ seat, card }]
        this.showStep = 0;           // 親の左どなりから順の手札（0〜人数-1。最後が親）、そのあとクリブ（人数）
        this.show = null;            // 数えている手札：{ step, owner, kind, cards, starter, items, total }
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

    // 操作できる人（ルール）。席が CPU かどうかは見ない（対戦の途中で席が CPU に替わっても、記録を再現できるように）
    actors() {
        if (this.phase === 'crib') return this.players.map(p => p.id).filter(seat => !this.cribDone[seat]);
        if (this.phase === 'play') return [this.turn];
        // 数え合わせの「次へ」は、どちらの席でも押せる（数えた本人が先頭）
        if (this.phase === 'show') return this.counting() ? [this.show.owner] : this.players.map((_, k) => (this.show.owner + k) % this.players.length);
        return [];
    }

    // 画面と CPU が操作を待つ人。数えた結果は、人が読んでから進めるので、数えた本人が CPU なら、人が「次へ」を押す
    waiting() {
        if (this.phase !== 'show' || this.counting()) return this.actors();
        const owner = this.show.owner;
        if (!this.players[owner].isCPU) return [owner];
        const human = this.players.find(p => !p.isCPU);
        return [human ? human.id : owner];
    }

    // 自分で数える遊び方で、申告を待っている
    counting() {
        return this.phase === 'show' && this.show.total === null;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handlers = { crib: { crib: this.putCrib }, play: { play: this.play }, show: this.counting() ? { count: this.declare } : { next: this.next } };
        const handler = handlers[this.phase]?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
            return this.fail(this.phase === 'crib' ? `まず、クリブに出す${this.giveCount}枚を選びます` : this.phase === 'play' ? '札を1枚出します' : '今はその操作はできません');
        }
        if (!this.actors().includes(playerId)) {
            return this.fail(this.phase === 'crib' ? 'もうクリブに出しました' : 'あなたの番ではありません');
        }
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => {
            if (command[key] !== undefined) recorded[key] = structuredClone(command[key]);
        });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // クリブに出す枚数（2人は2枚、3人・4人は1枚）
    get giveCount() {
        return dealSize(this.players.length) - KEEP_SIZE;
    }

    // seat から左へ k 人目の席
    after(seat, k = 1) {
        return (seat + k) % this.players.length;
    }

    // { type: 'crib', cards }：クリブに出す
    putCrib(seat, { cards }) {
        const player = this.players[seat];
        if (!Array.isArray(cards) || cards.length !== this.giveCount || new Set(cards).size !== cards.length) return this.fail(`クリブに出す札を、${this.giveCount}枚選びます`);
        if (!cards.every(c => isCard(c) && player.hand.includes(c))) return this.fail('持っていない札です');
        player.hand = player.hand.filter(c => !cards.includes(c));
        this.thrown[seat] = [...cards];
        this.crib.push(...cards);
        this.cribDone[seat] = true;
        this.emit({ type: 'crib', seat, cards: [...cards] });
        this.log(`${player.name}：クリブに${cards.length}枚出しました`);
        if (this.cribDone.every(Boolean)) this.startPlay();
        return true;
    }

    // { type: 'play', card }：札を1枚出す
    play(seat, { card }) {
        const player = this.players[seat];
        if (!isCard(card) || !player.hand.includes(card)) return this.fail('持っていない札です');
        if (this.count + cardValue(card) > COUNT_LIMIT) return this.fail(`合計が${COUNT_LIMIT}を超えるので、その札は出せません`);
        player.hand = player.hand.filter(c => c !== card);
        player.played.push(card);
        this.sequence.push({ seat, card });
        const result = pegPoints(this.sequence.map(s => s.card));
        this.count = result.count;
        const reached = result.total > 0 && this.gain(seat, result.total);
        this.emit({ type: 'play', seat, card, count: this.count, items: result.items, points: result.total });
        const scoring = result.items.map(item => `${KIND_TEXT[item.kind]}${item.kind === 'run' ? `（${item.n}枚）` : ''}で${item.points}点`).join('・');
        this.log(`${player.name}：${cardText(card)}を出して、合計${this.count}${scoring ? `（${scoring}）` : ''}`);
        if (reached) {
            this.endGame(seat);
            return true;
        }
        this.afterPlay(seat);
        return true;
    }

    // { type: 'count', points }：ショウの点を申告する
    declare(seat, { points }) {
        if (!Number.isInteger(points) || points < 0 || points > MAX_COUNT) return this.fail(`点は0〜${MAX_COUNT}で申告します`);
        const { owner, kind, cards } = this.show;
        const result = scoreHand(cards, this.starter, { crib: kind === 'crib' });
        const got = Math.min(points, result.total);
        const bonus = Math.abs(points - result.total);
        const reached = got > 0 && this.gain(owner, got);
        this.show = { ...this.show, items: result.items, total: result.total, declared: points, got, bonus };
        const rival = this.after(owner);
        const bonusReached = !reached && bonus > 0 && this.gain(rival, bonus);
        this.emit({ type: 'counted', ...structuredClone(this.show) });
        this.logShow(`申告${points}点・`);
        if (bonus > 0 && !reached) this.log(`${this.players[rival].name}：${points < result.total ? '数え落とし' : '数えすぎ'}の${bonus}点をもらいます`);
        if (reached) this.endGame(owner);
        else if (bonusReached) this.endGame(rival);
        return true;
    }

    logShow(prefix = '') {
        const { owner, kind, cards, items, total } = this.show;
        const what = kind === 'crib' ? 'クリブ' : '手札';
        const detail = breakdownText(items);
        this.log(`${this.players[owner].name}の${what}（${cards.map(cardText).join(' ')}）：${prefix}${total}点${detail ? `（${detail}）` : ''}`);
    }

    // { type: 'next' }：数え終えた手札を見て、次へ進む
    next() {
        if (this.showStep < this.players.length) {
            this.showStep++;
            this.enterShow();
        } else this.deal();
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        if (this.round > 1) this.dealer = this.after(this.dealer);
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => {
            p.hand = [];
            p.kept = [];
            p.played = [];
        });
        const size = dealSize(this.players.length);
        for (let i = 0; i < size; i++) this.players.forEach(p => p.hand.push(deck.pop()));
        this.players.forEach(p => { p.hand = sortCards(p.hand); });
        this.crib = this.players.length === 3 ? [deck.pop()] : []; // 3人はクリブに1枚を直接配る
        this.deck = deck;
        this.thrown = this.players.map(() => []);
        this.cribDone = this.players.map(() => false);
        this.passed = new Set();
        this.starter = null;
        this.count = 0;
        this.sequence = [];
        this.show = null;
        this.showStep = 0;
        this.turn = null;
        this.phase = 'crib';
        this.log(`第${this.round}ハンド（${this.players[this.dealer].name}が親）`);
        this.emit({ type: 'deal', round: this.round, hands: this.players.map(p => [...p.hand]) });
    }

    // 全員がクリブに出したら、スターターをめくって、ペギングを始める
    startPlay() {
        this.players.forEach(p => {
            p.kept = sortCards(p.hand);
        });
        this.starter = this.deck[Math.floor(this.random() * this.deck.length)];
        const heels = this.starter[0] === 'J';
        const reached = heels && this.gain(this.dealer, 2);
        this.emit({ type: 'cut', starter: this.starter, heels, seat: this.dealer, points: heels ? 2 : 0 });
        this.log(`スターター：${cardText(this.starter)}`);
        if (heels) this.log(`${this.players[this.dealer].name}：ジャックのヒールズで2点`);
        if (reached) return this.endGame(this.dealer);
        this.phase = 'play';
        this.turn = this.after(this.dealer);
        this.emit({ type: 'turn', seat: this.turn });
        return undefined;
    }

    canPlay(seat) {
        return this.players[seat].hand.some(c => this.count + cardValue(c) <= COUNT_LIMIT);
    }

    // seat が札を出したあとの手番：左から順に、出せる人へ（出せない人はゴー）。だれも出せなければ場を流す
    afterPlay(seat) {
        if (this.count === COUNT_LIMIT) {
            this.clearSequence();
            return this.lead(seat);
        }
        const order = this.players.map((_, k) => this.after(seat, k + 1)); // 最後が seat 自身
        const found = order.findIndex(s => this.canPlay(s));
        if (found >= 0) {
            for (const skipped of order.slice(0, found)) {
                if (this.players[skipped].hand.length === 0) continue;
                // 3人・4人は、同じ場で「ゴー」を言うのは1回だけ
                if (this.players.length > 2 && this.passed.has(skipped)) continue;
                this.passed.add(skipped);
                this.emit({ type: 'go', seat: skipped });
                this.log(`${this.players[skipped].name}：出せないのでゴー`);
            }
            this.turn = order[found];
            this.emit({ type: 'turn', seat: this.turn });
            return undefined;
        }
        // だれも出せない：最後に出した人が1点（札を出し切ったときは「ラスト」）
        const last = this.players.every(p => p.hand.length === 0);
        const reached = this.gain(seat, 1);
        const label = last ? 'ラスト' : 'ゴー';
        this.emit({ type: 'point', seat, points: 1, label });
        this.log(`${this.players[seat].name}：${label}で1点`);
        if (reached) return this.endGame(seat);
        this.clearSequence();
        return this.lead(seat);
    }

    // 場を流す
    clearSequence() {
        this.count = 0;
        this.sequence = [];
        this.passed = new Set();
        this.emit({ type: 'reset' });
    }

    // 新しい場の最初に出す人：last の左から順に、札のある人。だれも札がなければ数え合わせへ
    lead(last) {
        const next = this.players.map((_, k) => this.after(last, k + 1)).find(s => this.players[s].hand.length > 0);
        if (next !== undefined) this.turn = next;
        else return this.startShow();
        this.emit({ type: 'turn', seat: this.turn });
        return undefined;
    }

    startShow() {
        this.phase = 'show';
        this.turn = null;
        this.showStep = 0;
        this.enterShow();
    }

    // 数え合わせの1つ（親の左どなりから順の手札 → 親の手札 → クリブ）を数えて、点を足す
    enterShow() {
        const step = this.showStep;
        const crib = step === this.players.length;
        const owner = crib ? this.dealer : this.after(this.dealer, step + 1);
        const cards = crib ? sortCards(this.crib) : [...this.players[owner].kept];
        if (this.options.muggins) {
            this.show = { step, owner, kind: crib ? 'crib' : 'hand', cards, starter: this.starter, items: [], total: null };
            this.emit({ type: 'show', ...structuredClone(this.show) });
            return;
        }
        const result = scoreHand(cards, this.starter, { crib });
        const reached = result.total > 0 && this.gain(owner, result.total);
        this.show = { step, owner, kind: crib ? 'crib' : 'hand', cards, starter: this.starter, items: result.items, total: result.total };
        this.emit({ type: 'show', ...structuredClone(this.show) });
        this.logShow();
        if (reached) this.endGame(owner);
    }

    // seat の組の席（2人・3人は本人だけ）
    mates(seat) {
        const n = this.players.length;
        return this.players.filter(p => sideOf(p.id, n) === sideOf(seat, n));
    }

    // 点を足す（4人は組の2人に同じ点）。目標に着いたら true
    gain(seat, points) {
        this.mates(seat).forEach(player => {
            player.back = player.score;
            player.score = Math.min(this.options.target, player.score + points);
        });
        return this.players[seat].score >= this.options.target;
    }

    endGame(seat) {
        this.phase = 'end';
        this.turn = null;
        const winners = this.mates(seat);
        this.winners = winners.map(p => p.id);
        const loser = this.players[this.after(seat)].score;
        const target = this.options.target;
        // スキンクは、相手が1つ（2人・4人の2組）のときだけ
        const skunk = this.players.length === 3 ? 0 : loser < Math.round(target * 0.5) ? 2 : loser < Math.round(target * 0.75) ? 1 : 0; // 121点なら 60点以下はダブルスキンク・90点以下はスキンク
        this.emit({ type: 'end', winners: [...this.winners], scores: this.players.map(p => p.score), skunk });
        this.log(`${winners.map(p => p.name).join('・')}${winners.length > 1 ? 'の組' : ''}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            target: this.options.target,
            turn: this.turn,
            actors: this.waiting(),
            dealer: this.dealer,
            count: this.count,
            sequence: this.sequence.map(s => ({ ...s })),
            starter: this.starter,
            cribCount: this.crib.length,
            cribDone: [...this.cribDone],
            teams: this.players.length === 4,
            give: this.giveCount,
            show: structuredClone(this.show),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, score: p.score, back: p.back, played: [...p.played]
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
