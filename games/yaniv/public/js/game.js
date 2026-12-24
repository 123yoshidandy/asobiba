/**
 * ヤニブ（イスラエル発のラミー系のトランプ）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・山札の並びはシードから決まる）
 *
 * カードは「数字＋マーク」の2文字（例：'AS'・'TD'・'7H'）。数字は A 2〜9 T J Q K（T は10）。マークは S♠・H♥・D♦・C♣。
 * ジョーカーは 'X1'・'X2'（計54枚）。席は 0〜（2〜5人）。
 *
 * ルール
 * - 各自に5枚を配り、1枚を表にして捨て札の始まりにし、残りを山札にする。配る人は1ラウンドごとに交代し、配る人の次の人から始める
 * - 点は A=1・2〜10=その数・J Q K=10・ジョーカー=0。手札の点の合計が低いほどよい
 * - 自分の番は、次の順に進む
 *   ① 札を1枚以上捨てる。捨てられるのは、1枚だけ・同じ数字の2枚以上（セット）・同じマークで数字が続く3枚以上（ラン。A は1だけで、K→A とは続かない）。
 *      ジョーカーはどの札の代わりにもなる（セットにもランにも使える）
 *   ② 山札の1枚か、直前の人が捨てた札の端の1枚（捨てた札を並べた順の、いちばん左かいちばん右）を引く
 * - ヤニブ：自分の番の初め（捨てる前）に、手札の点の合計が7点以下なら、「ヤニブ」と宣言してラウンドを終えられる
 *   手札を全員が見せる。宣言した人の点が、ほかの全員より少なければ、宣言した人は0点で、ほかの人は手札の点がそのまま加点
 *   ほかの人に、宣言した人以下の人がいれば「アサフ」：宣言した人は、手札の点に30点を足して加点。
 *   いちばん低い人（同点なら、宣言した人の次から手番の順で早い人）は0点、ほかの人は手札の点がそのまま加点
 * - 点を足したあと、ちょうど50の倍数（50・100・150・200）になったら、その人の点は半分になる
 * - 加点のあとに目標の点（50・100・200）を超えた人がいたら、ゲームは終わり。いちばん点が低い人の勝ち（同点なら同時に勝ち）
 *
 * 細かい所で決めたこと
 * - 捨てた札の端を引くときは、セットは並べた順の左右の端（マークの順に並べ、ジョーカーは右端）。ランは小さい数が左
 * - ランにジョーカーが入るときは、足りない所を埋め、余ったら大きい数の側（K まで）、さらに余ったら小さい数の側に付く
 * - 山札がなくなったら、ひとつ前の人が捨てた札を残して、ほかの捨て札を切り直して山札にする
 * - 席が離れたり脱落したりする決まり（目標を超えた人が抜けて続ける）は付けない。誰かが超えた時点で終わりにする
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const HAND_SIZE = 5;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANK_CHARS = 'A23456789TJQK';
export const JOKERS = ['X1', 'X2'];
export const DECK = [...SUITS.flatMap(s => [...RANK_CHARS].map(r => r + s)), ...JOKERS];
export const TARGET_CHOICES = [50, 100, 200];
export const DEFAULT_TARGET = 100;
export const YANIV_MAX = 7;          // ヤニブを宣言できる手札の点の上限
export const ASSAF_PENALTY = 30;     // アサフ（宣言が外れたとき）に、宣言した人に足す点
export const HALVE_STEP = 50;        // ちょうどこの倍数になったら、点が半分になる
const MAX_LOGS = 400;
const MAX_EVENTS = 150;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { discard: ['cards'], draw: ['from', 'card'], yaniv: [] };

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };

export const isJoker = (card) => typeof card === 'string' && card[0] === 'X';
export const suitOf = (card) => (isJoker(card) ? null : card[1]);
export const rankOf = (card) => (isJoker(card) ? 0 : RANK_CHARS.indexOf(card[0]) + 1); // A=1 … K=13、ジョーカーは 0
export const rankLabel = (card) => (isJoker(card) ? 'JK' : card[0] === 'T' ? '10' : card[0]);
export const cardText = (card) => (isJoker(card) ? 'ジョーカー' : `${SUIT_MARKS[card[1]]}${rankLabel(card)}`);
const isCard = (card) => typeof card === 'string' && DECK.includes(card);

// 札の点（A=1、2〜10はその数、J・Q・K=10、ジョーカー=0）
export const cardPoints = (card) => (isJoker(card) ? 0 : Math.min(10, rankOf(card)));
export const handPoints = (cards) => cards.reduce((sum, c) => sum + cardPoints(c), 0);
export const canYaniv = (hand) => hand.length > 0 && handPoints(hand) <= YANIV_MAX;
// 画面の「ヤニブ」を押せない理由。points：点が超えている / picked：捨てる札を選んでいる（「捨てる」との押し間違いを防ぐ） / null：押せる
export const yanivBlock = (hand, picked) => (!canYaniv(hand) ? 'points' : picked.length > 0 ? 'picked' : null);

// 手札の並び：数字順（同じ数字はマークの順）か、マーク順（同じマークは数字の順）。ジョーカーは最後
export function sortCards(cards, mode = 'rank') {
    const key = (c) => {
        if (isJoker(c)) return [99, JOKERS.indexOf(c)];
        return mode === 'suit' ? [SUITS.indexOf(suitOf(c)), rankOf(c)] : [rankOf(c), SUITS.indexOf(suitOf(c))];
    };
    return [...cards].sort((a, b) => {
        const [a1, a2] = key(a);
        const [b1, b2] = key(b);
        return a1 - b1 || a2 - b2;
    });
}

export const normalizeTarget = (target) => (TARGET_CHOICES.includes(Number(target)) ? Number(target) : DEFAULT_TARGET);

// ---- 捨てる札の形 ----

/**
 * 札の集まりが、1回に捨てられる形かを調べる。形でなければ null
 * 返す値：{ type: 'single' | 'set' | 'run', cards, points }（cards は並べた順。ランは小さい数が左、セットはマーク順でジョーカーが右）
 * ランは { suit, low, high } も付く。セットは { rank }（ジョーカーだけなら 0）
 */
export function groupShape(cards) {
    if (!Array.isArray(cards) || cards.length < 1 || cards.length > 6 || !cards.every(isCard) || new Set(cards).size !== cards.length) return null;
    const points = handPoints(cards);
    if (cards.length === 1) return { type: 'single', cards: [...cards], points };
    const real = cards.filter(c => !isJoker(c));
    const jokers = cards.filter(isJoker);
    if (real.every(c => rankOf(c) === rankOf(real[0]))) {
        return { type: 'set', rank: real.length > 0 ? rankOf(real[0]) : 0, cards: [...sortCards(real, 'suit'), ...jokers], points };
    }
    if (cards.length < 3) return null;
    const suit = suitOf(real[0]);
    if (!real.every(c => suitOf(c) === suit)) return null;
    const ranks = real.map(rankOf).sort((a, b) => a - b);
    if (new Set(ranks).size !== ranks.length) return null;
    let low = ranks[0];
    let high = ranks.at(-1);
    let spare = jokers.length - (high - low + 1 - ranks.length);
    if (spare < 0) return null;
    while (spare > 0 && high < 13) { high++; spare--; }
    while (spare > 0 && low > 1) { low--; spare--; }
    if (spare > 0) return null;
    const out = [];
    let next = 0;
    for (let r = low; r <= high; r++) {
        const card = RANK_CHARS[r - 1] + suit;
        out.push(real.includes(card) ? card : jokers[next++]);
    }
    return { type: 'run', suit, low, high, cards: out, points };
}

// 手札から捨てられる形を、すべて挙げる（groupShape の配列）
export function discardOptions(hand) {
    const options = [];
    for (let mask = 1; mask < (1 << hand.length); mask++) {
        const shape = groupShape(hand.filter((_, i) => (mask >> i) & 1));
        if (shape) options.push(shape);
    }
    return options;
}

// 捨てた札の並びのうち、引ける端の札（1枚なら、その札だけ）
export const groupEnds = (cards) => (cards.length <= 1 ? [...cards] : [cards[0], cards.at(-1)]);

export const groupName = (shape) => (shape.type === 'single' ? '1枚' : shape.type === 'set' ? `同じ数字の${shape.cards.length}枚` : `${SUIT_MARKS[shape.suit]}の連番${shape.cards.length}枚`);

// ---- 点の数え方 ----

/**
 * ヤニブ宣言のあとの点を計算する（Game の外でも使えるように分けてある）
 * totals：席ごとの手札の点、caller：宣言した席
 * 返す値：{ kind: 'yaniv' | 'assaf', assafer: アサフで0点になる席（なければ null）, gains: 席ごとの加点 }
 */
export function scoreRound(totals, caller) {
    const count = totals.length;
    const others = [];
    for (let k = 1; k < count; k++) others.push((caller + k) % count); // 宣言した人の次から、手番の順
    const best = Math.min(...others.map(s => totals[s]));
    const assafer = best <= totals[caller] ? others.find(s => totals[s] === best) : null;
    const gains = totals.map((total, seat) => {
        if (seat === caller) return assafer === null ? 0 : total + ASSAF_PENALTY;
        return seat === assafer ? 0 : total;
    });
    return { kind: assafer === null ? 'yaniv' : 'assaf', assafer, gains };
}

// 点を足したあと、ちょうど 50 の倍数なら半分にする
export const halveScore = (score) => (score > 0 && score % HALVE_STEP === 0 ? score / 2 : score);

export default class Game {
    // players: [{ name, isCPU }]（2〜5人）、options: { seed, target, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('人数は2〜5人です');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target) };
        // オンライン対戦の CPU の強さ（ルールには関わらない。保存して、読み込んだあとも同じ強さで続ける）
        if (typeof options.cpuLevel === 'string') this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], score: 0
        }));
        this.round = 0;
        this.phase = 'discard';      // discard：捨てる（またはヤニブ） / draw：引く / end：終わり
        this.turn = 0;
        this.dealer = 0;
        this.stock = [];             // 山札（上は末尾）
        this.pile = [];              // 捨て札：捨てた順の組 { seat, cards }（いちばん新しい組は末尾）
        this.known = [];             // 捨て札から引いて、まだ手札にある札（ほかの人が知っている）
        this.thrown = [];            // 各自がこのラウンドに捨てた札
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
        const handlers = { discard: { discard: this.discard, yaniv: this.yaniv }, draw: { draw: this.draw } };
        const handler = handlers[this.phase]?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
            return this.fail(this.phase === 'draw' ? 'このあと、山札か捨て札の端から1枚引きます' : '先に、札を捨てます');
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

    // { type: 'discard', cards: [札...] }：札を捨てる（そのあと、引く）
    discard(seat, { cards }) {
        const player = this.players[seat];
        if (!Array.isArray(cards) || cards.length === 0) return this.fail('捨てる札を選びます');
        if (!cards.every(c => isCard(c) && player.hand.includes(c))) return this.fail('持っていない札です');
        const shape = groupShape(cards);
        if (!shape) return this.fail('その札は、いっしょには捨てられません（同じ数字か、同じマークの3枚以上の連番）');
        player.hand = player.hand.filter(c => !shape.cards.includes(c));
        this.known[seat] = this.known[seat].filter(c => !shape.cards.includes(c));
        this.pile.push({ seat, cards: [...shape.cards] });
        this.thrown[seat].push(...shape.cards);
        this.phase = 'draw';
        this.emit({ type: 'discard', seat, cards: [...shape.cards], kind: shape.type });
        this.log(`${player.name}：${shape.cards.map(cardText).join(' ')}を捨てました`);
        return true;
    }

    // { type: 'draw', from: 'stock' | 'discard', card }：山札から引く、または、直前の人が捨てた札の端を引く
    draw(seat, { from, card }) {
        const player = this.players[seat];
        let drawn;
        if (from === 'stock') {
            if (this.stock.length === 0) return this.fail('山札がありません');
            drawn = this.stock.pop();
            this.emit({ type: 'draw', seat, from, card: drawn });
            this.log(`${player.name}：山札から引きました`);
        } else if (from === 'discard') {
            const group = this.pile.at(-2);
            if (!group) return this.fail('引ける捨て札がありません');
            if (!groupEnds(group.cards).includes(card)) return this.fail('捨てた札の端の札だけを引けます');
            drawn = card;
            group.cards = group.cards.filter(c => c !== card);
            if (group.cards.length === 0) this.pile.splice(this.pile.length - 2, 1);
            this.known[seat].push(drawn);
            this.emit({ type: 'draw', seat, from, card: drawn });
            this.log(`${player.name}：捨て札の${cardText(drawn)}を引きました`);
        } else return this.fail('引く場所が正しくありません');
        player.hand = sortCards([...player.hand, drawn]);
        this.refillStock();
        this.nextTurn(seat);
        return true;
    }

    // { type: 'yaniv' }：番の初めに、手札が7点以下なら、ラウンドを終える
    yaniv(seat) {
        const player = this.players[seat];
        const points = handPoints(player.hand);
        if (points > YANIV_MAX) return this.fail(`手札が${YANIV_MAX}点を超えているので、ヤニブはできません`);
        this.emit({ type: 'yaniv', seat, points });
        this.log(`${player.name}：ヤニブ！（手札 ${points}点）`);
        this.finishRound(seat);
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        const count = this.players.length;
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => { p.hand = []; });
        for (let i = 0; i < HAND_SIZE; i++) this.players.forEach(p => p.hand.push(deck.pop()));
        this.players.forEach(p => { p.hand = sortCards(p.hand); });
        this.pile = [{ seat: null, cards: [deck.pop()] }];
        this.stock = deck;
        this.known = this.players.map(() => []);
        this.thrown = this.players.map(() => []);
        this.dealer = (this.round + count - 2) % count;   // 1ラウンド目は最後の席が配る（席0が先に動く）
        this.turn = (this.dealer + 1) % count;
        this.phase = 'discard';
        this.log(`第${this.round}ラウンド`);
        this.emit({ type: 'deal', round: this.round, hands: this.hands() });
    }

    hands() {
        return this.players.map(p => [...p.hand]);
    }

    nextTurn(seat) {
        this.turn = (seat + 1) % this.players.length;
        this.phase = 'discard';
        this.emit({ type: 'turn', seat: this.turn });
    }

    // 山札がなくなったら、いちばん新しい組を残して、ほかの捨て札を切り直す
    refillStock() {
        if (this.stock.length > 0 || this.pile.length < 2) return;
        const last = this.pile.pop();
        this.stock = shuffle(this.pile.flatMap(g => g.cards), this.random);
        this.pile = [last];
        this.emit({ type: 'reshuffle', count: this.stock.length });
        this.log('山札がなくなったので、捨て札を切り直しました');
    }

    // ヤニブのあと、点を数える
    finishRound(caller) {
        const totals = this.players.map(p => handPoints(p.hand));
        const result = scoreRound(totals, caller);
        const halved = this.players.map(() => false);
        this.players.forEach(p => {
            const added = p.score + result.gains[p.id];
            p.score = halveScore(added);
            halved[p.id] = p.score !== added;
        });
        const reveal = this.players.map(p => sortCards(p.hand));
        this.emit({
            type: 'roundEnd', round: this.round, kind: result.kind, caller, assafer: result.assafer, totals, gains: result.gains, halved, reveal,
            scores: this.players.map(p => p.score)
        });
        const name = this.players[caller].name;
        this.log(result.kind === 'assaf'
            ? `第${this.round}ラウンド：${name}のヤニブは、${this.players[result.assafer].name}にアサフされました（${name} +${result.gains[caller]}点）`
            : `第${this.round}ラウンド：${name}のヤニブが通りました`);
        if (this.players.some(p => p.score > this.options.target)) this.endGame();
        else this.deal();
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
        const top = this.pile.at(-1)?.cards ?? [];
        // 引ける札の並び：自分の番の初めなら、直前の人が捨てた組。捨てたあとなら、その一つ前の組
        const pickable = this.phase === 'discard' ? top : this.phase === 'draw' ? (this.pile.at(-2)?.cards ?? []) : [];
        return {
            phase: this.phase,
            round: this.round,
            target: this.options.target,
            turn: this.turn,
            dealer: this.dealer,
            stockCount: this.stock.length,
            top: [...top],
            pickable: [...pickable],
            pileCards: this.pile.flatMap(g => g.cards),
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
