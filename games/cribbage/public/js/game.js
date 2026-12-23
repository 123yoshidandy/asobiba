/**
 * クリベッジ（トランプの2人用ゲーム）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・切り札の札はシードから決まる）
 *
 * カードは「数字＋マーク」の2文字（例：'AS'・'TD'・'7H'）。数字は A 2〜9 T J Q K（T は10）。マークは S♠・H♥・D♦・C♣。ジョーカーはなし（52枚）。
 * 席は 0 と 1 の2人。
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
 * - ペギングの点と、ショウの点の数え間違いはない（ゲームが数える）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
export const DEAL_SIZE = 6;
export const KEEP_SIZE = 4;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANK_CHARS = 'A23456789TJQK';
export const DECK = SUITS.flatMap(s => [...RANK_CHARS].map(r => r + s));
export const TARGET_CHOICES = [61, 121];
export const DEFAULT_TARGET = 121;
export const COUNT_LIMIT = 31;
const MAX_LOGS = 400;
const MAX_EVENTS = 150;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { crib: ['cards'], play: ['card'], next: [] };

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
    // players: [{ name, isCPU }]（2人）、options: { seed, target, cpuLevel }
    constructor(players, options = {}) {
        if (players.length !== 2) throw new Error('人数は2人です');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target) };
        // オンライン対戦の CPU の強さ（ルールには関わらない。保存して、読み込んだあとも同じ強さで続ける）
        if (typeof options.cpuLevel === 'string') this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], kept: [], score: 0, back: 0, played: []
        }));
        this.round = 0;
        this.phase = 'crib';         // crib：クリブに出す / play：ペギング / show：数え合わせ / end：終わり
        this.dealer = this.random() < 0.5 ? 0 : 1;   // 1ハンド目の親（あとは交代）
        this.turn = null;
        this.deck = [];
        this.crib = [];
        this.thrown = [[], []];      // 各自がクリブに出した札
        this.cribDone = [false, false];
        this.starter = null;
        this.count = 0;              // 場の合計
        this.sequence = [];          // 今の場の札 [{ seat, card }]
        this.showStep = 0;           // 0：親でない人の手札 1：親の手札 2：クリブ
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
        if (this.phase === 'crib') return [0, 1].filter(seat => !this.cribDone[seat]);
        if (this.phase === 'play') return [this.turn];
        // 数え合わせの「次へ」は、どちらの席でも押せる（数えた本人が先頭）
        if (this.phase === 'show') return [this.show.owner, 1 - this.show.owner];
        return [];
    }

    // 画面と CPU が操作を待つ人。数えた結果は、人が読んでから進めるので、数えた本人が CPU なら、人が「次へ」を押す
    waiting() {
        if (this.phase !== 'show') return this.actors();
        const owner = this.show.owner;
        if (!this.players[owner].isCPU) return [owner];
        const human = this.players.find(p => !p.isCPU);
        return [human ? human.id : owner];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handlers = { crib: { crib: this.putCrib }, play: { play: this.play }, show: { next: this.next } };
        const handler = handlers[this.phase]?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
            return this.fail(this.phase === 'crib' ? 'まず、クリブに出す2枚を選びます' : this.phase === 'play' ? '札を1枚出します' : '今はその操作はできません');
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

    // { type: 'crib', cards: [札, 札] }：クリブに2枚出す
    putCrib(seat, { cards }) {
        const player = this.players[seat];
        if (!Array.isArray(cards) || cards.length !== 2 || cards[0] === cards[1]) return this.fail('クリブに出す札を、2枚選びます');
        if (!cards.every(c => isCard(c) && player.hand.includes(c))) return this.fail('持っていない札です');
        player.hand = player.hand.filter(c => !cards.includes(c));
        this.thrown[seat] = [...cards];
        this.crib.push(...cards);
        this.cribDone[seat] = true;
        this.emit({ type: 'crib', seat, cards: [...cards] });
        this.log(`${player.name}：クリブに2枚出しました`);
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

    // { type: 'next' }：数え終えた手札を見て、次へ進む
    next() {
        if (this.showStep < 2) {
            this.showStep++;
            this.enterShow();
        } else this.deal();
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        if (this.round > 1) this.dealer = 1 - this.dealer;
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => {
            p.hand = [];
            p.kept = [];
            p.played = [];
        });
        for (let i = 0; i < DEAL_SIZE; i++) this.players.forEach(p => p.hand.push(deck.pop()));
        this.players.forEach(p => { p.hand = sortCards(p.hand); });
        this.deck = deck;
        this.crib = [];
        this.thrown = [[], []];
        this.cribDone = [false, false];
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

    // 2人ともクリブに出したら、スターターをめくって、ペギングを始める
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
        this.turn = 1 - this.dealer;
        this.emit({ type: 'turn', seat: this.turn });
        return undefined;
    }

    canPlay(seat) {
        return this.players[seat].hand.some(c => this.count + cardValue(c) <= COUNT_LIMIT);
    }

    // seat が札を出したあとの手番：相手が出せれば相手、出せなければ自分が続ける。2人とも出せなければ場を流す
    afterPlay(seat) {
        const opp = 1 - seat;
        if (this.count === COUNT_LIMIT) {
            this.clearSequence();
            return this.lead(opp, seat);
        }
        if (this.canPlay(opp)) {
            this.turn = opp;
            this.emit({ type: 'turn', seat: opp });
            return undefined;
        }
        if (this.canPlay(seat)) {
            if (this.players[opp].hand.length > 0) {
                this.emit({ type: 'go', seat: opp });
                this.log(`${this.players[opp].name}：出せないのでゴー`);
            }
            this.turn = seat;
            this.emit({ type: 'turn', seat });
            return undefined;
        }
        // 2人とも出せない：最後に出した人が1点（札を出し切ったときは「ラスト」）
        const last = this.players.every(p => p.hand.length === 0);
        const reached = this.gain(seat, 1);
        const label = last ? 'ラスト' : 'ゴー';
        this.emit({ type: 'point', seat, points: 1, label });
        this.log(`${this.players[seat].name}：${label}で1点`);
        if (reached) return this.endGame(seat);
        this.clearSequence();
        return this.lead(opp, seat);
    }

    // 場を流す
    clearSequence() {
        this.count = 0;
        this.sequence = [];
        this.emit({ type: 'reset' });
    }

    // 新しい場の最初に出す人：first、札がなければ other。2人とも札がなければ数え合わせへ
    lead(first, other) {
        if (this.players[first].hand.length > 0) this.turn = first;
        else if (this.players[other].hand.length > 0) this.turn = other;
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

    // 数え合わせの1つ（親でない人の手札 → 親の手札 → クリブ）を数えて、点を足す
    enterShow() {
        const step = this.showStep;
        const owner = step === 0 ? 1 - this.dealer : this.dealer;
        const crib = step === 2;
        const cards = crib ? sortCards(this.crib) : [...this.players[owner].kept];
        const result = scoreHand(cards, this.starter, { crib });
        const reached = result.total > 0 && this.gain(owner, result.total);
        this.show = { step, owner, kind: crib ? 'crib' : 'hand', cards, starter: this.starter, items: result.items, total: result.total };
        this.emit({ type: 'show', ...structuredClone(this.show) });
        const what = crib ? 'クリブ' : '手札';
        const detail = breakdownText(result.items);
        this.log(`${this.players[owner].name}の${what}（${cards.map(cardText).join(' ')}）：${result.total}点${detail ? `（${detail}）` : ''}`);
        if (reached) this.endGame(owner);
    }

    // 点を足す。目標に着いたら true
    gain(seat, points) {
        const player = this.players[seat];
        player.back = player.score;
        player.score = Math.min(this.options.target, player.score + points);
        return player.score >= this.options.target;
    }

    endGame(seat) {
        this.phase = 'end';
        this.turn = null;
        this.winners = [seat];
        const loser = this.players[1 - seat].score;
        const target = this.options.target;
        const skunk = loser < Math.round(target * 0.5) ? 2 : loser < Math.round(target * 0.75) ? 1 : 0; // 121点なら 60点以下はダブルスキンク・90点以下はスキンク
        this.emit({ type: 'end', winners: [...this.winners], scores: this.players.map(p => p.score), skunk });
        this.log(`${this.players[seat].name}の勝ちです`);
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
