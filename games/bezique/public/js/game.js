/**
 * ベジーク（Bezique）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'7C'・'TD'・'KS'・'AH'）。T は10。スートは C♣・D♦・S♠・H♥
 * 席は 0 と 1 の2人
 *
 * ルール（2組のベジーク。簡略にした点は README に書いた）
 * - 7・8・9・J・Q・K・10・A の32枚を2組、全部で64枚（強さもこの順。同じ札が2枚ずつある）
 * - 1回の配り：各自に8枚。次の1枚を表向きにして山札の一番下に置く（そのスートが切り札）。山札は48枚（表向きの札を含む）
 *   親は、表向きの札が切り札の7なら10点。子（親でない人）が先に出す
 * - トリック：同じスートなら高いほう、切り札が出ていれば切り札が取る（同じ札なら先に出したほう）。取った人が次に先に出す
 *   山札があるあいだは、出す札に決まりはない
 * - トリックのあと、山札があれば、取った人はメルド（札の組み合わせ）を1つだけ宣言できる。宣言した札は場に表向きで残り、
 *   手札と同じように出せる（手札は場の札を含めて8枚）。そのあと、取った人が先に1枚、負けた人が次の1枚を引く（最後の1枚は表向きの切り札）
 * - メルド：マリッジ（同じスートの K+Q）20点・切り札のマリッジ 40点・シークエンス（切り札の A・10・K・Q・J）250点・
 *   ベジーク（スペードの Q＋ダイヤの J）40点・ダブルベジーク（その2組）500点・同じ数の4枚（4つのスート）：A 100・K 80・Q 60・J 40点
 *   宣言には、手札から1枚以上、新しく使う。場の札は、ほかの種類のメルドに使い回せる（同じ種類には使えない）
 * - 切り札の7を出すと、すぐに10点
 * - 山札がなくなったあとは、スートについて、勝てる札があれば勝てる札を出す（なければ切り札）。メルドはできない
 * - 配りの終わり：取ったトリックの A と 10（ブリスク）1枚につき10点、最後のトリックを取った人に10点を足す
 *   点が目標（500・1000・1500）に先に着いた人の勝ち（メルドの宣言で着いたら、すぐに終わる。配りの終わりに2人とも着いたら高いほう、同点なら続ける）
 *
 * 公式ルールにないので、次のように決めた
 * - 最初の親は席1（自分が子で先に出す）。親は配りごとに交代する
 * - 場の札を手札に戻す決まりは使わない（場の札は、そのまま出せる）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 2;
export const HAND_SIZE = 8;
export const SUITS = ['C', 'D', 'S', 'H'];
export const RANKS = ['7', '8', '9', 'J', 'Q', 'K', 'T', 'A'];
export const TARGETS = [500, 1000, 1500];
export const DEFAULT_TARGET = 1000;
export const FIRST_DEALER = 1;
export const DIX_POINTS = 10;
export const BRISQUE_POINTS = 10;
export const LAST_TRICK_POINTS = 10;
const MAX_LOGS = 200;
const MAX_EVENTS = 160;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['card', 'table'], meld: ['id'], skip: [] };

export const normalizeTarget = (value) => (TARGETS.includes(Number(value)) ? Number(value) : DEFAULT_TARGET);
export const SUIT_NAMES = { C: 'クラブ', D: 'ダイヤ', S: 'スペード', H: 'ハート' };
export const DECK = [0, 1].flatMap(() => SUITS.flatMap(s => RANKS.map(r => r + s)));
export const suitOf = (card) => card[1];
export const rankIndex = (card) => RANKS.indexOf(card[0]);
export const isBrisque = (card) => card[0] === 'A' || card[0] === 'T';
export const pointsOf = (card) => (isBrisque(card) ? BRISQUE_POINTS : 0);
export const otherSeat = (seat) => 1 - seat;
export const rankLabel = (card) => (card[0] === 'T' ? '10' : card[0]);

// 手札の並び：切り札を左に、そのあとスートの順。同じスートは強い順
export function sortCards(cards, trump = null) {
    const group = (card) => (suitOf(card) === trump ? -1 : SUITS.indexOf(suitOf(card)));
    return [...cards].sort((a, b) => group(a) - group(b) || rankIndex(b) - rankIndex(a));
}

// トリックを取る人（2人の2枚）。同じ札なら先に出した人
export function trickWinner(trick, trump) {
    const [a, b] = trick;
    if (suitOf(b.card) === suitOf(a.card)) return rankIndex(b.card) > rankIndex(a.card) ? b.seat : a.seat;
    return suitOf(b.card) === trump ? b.seat : a.seat;
}

// 出せる札（重ならない札の一覧）。strict（山札がなくなった）のとき、受ける側は、最初のスートについて、勝てる札があれば勝てる札を出す
export function legalCards(cards, trick, trump, strict) {
    const unique = [...new Set(cards)];
    if (trick.length === 0 || !strict) return unique;
    const led = trick[0].card;
    const follow = unique.filter(c => suitOf(c) === suitOf(led));
    if (follow.length > 0) {
        const higher = follow.filter(c => rankIndex(c) > rankIndex(led));
        return higher.length > 0 ? higher : follow;
    }
    const trumps = unique.filter(c => suitOf(c) === trump);
    return trumps.length > 0 ? trumps : unique;
}

// ---- メルド ----

// メルドの定義。kind は、場の札に付ける種類（同じ種類には使い回せない）
export function meldDefs(trump) {
    const defs = SUITS.map(s => ({
        id: `marriage:${s}`, kind: 'marriage', suit: s, cards: [`K${s}`, `Q${s}`],
        points: s === trump ? 40 : 20, name: s === trump ? 'ロイヤルマリッジ' : 'マリッジ'
    }));
    defs.push({ id: 'sequence', kind: 'sequence', suit: trump, cards: ['A', 'T', 'K', 'Q', 'J'].map(r => r + trump), points: 250, name: 'シークエンス' });
    defs.push({ id: 'bezique', kind: 'bezique', suit: null, cards: ['QS', 'JD'], points: 40, name: 'ベジーク' });
    defs.push({ id: 'double', kind: 'double', suit: null, cards: ['QS', 'QS', 'JD', 'JD'], points: 500, name: 'ダブルベジーク' });
    [['A', 100], ['K', 80], ['Q', 60], ['J', 40]].forEach(([r, points]) => {
        defs.push({ id: `four:${r}`, kind: 'four', suit: null, cards: SUITS.map(s => r + s), points, name: `${r === 'T' ? '10' : r}の4枚` });
    });
    return defs;
}

// 札の割り当て：場の札（同じ種類に使っていないもの）を先に使い、足りない分を手札から。手札から1枚以上使うこと
function resolveMeld(def, hand, table) {
    const usedTable = new Set();
    const handLeft = [...hand];
    const fromHand = [];
    const fromTable = [];
    for (const card of def.cards) {
        const ti = table.findIndex((t, i) => t.card === card && !usedTable.has(i) && !t.kinds.includes(def.kind));
        if (ti >= 0) {
            usedTable.add(ti);
            fromTable.push(ti);
            continue;
        }
        const hi = handLeft.indexOf(card);
        if (hi < 0) return null;
        handLeft.splice(hi, 1);
        fromHand.push(card);
    }
    if (fromHand.length === 0) {
        // 全部が場の札なら、1枚を手札の同じ札に替えられるときだけ
        for (let k = 0; k < fromTable.length; k++) {
            const card = table[fromTable[k]].card;
            if (hand.includes(card)) {
                fromTable.splice(k, 1);
                fromHand.push(card);
                break;
            }
        }
        if (fromHand.length === 0) return null;
    }
    return { fromHand, fromTable };
}

// 宣言できるメルド（手札と場の札から）。{ id, kind, name, points, cards }
export function meldOptions(hand, table, trump) {
    const list = [];
    for (const def of meldDefs(trump)) {
        if (resolveMeld(def, hand, table)) list.push({ id: def.id, kind: def.kind, name: def.name, points: def.points, suit: def.suit, cards: [...def.cards] });
    }
    return list;
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, target }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [],        // 手札（場に出していない札）
            table: [],       // 場の札（宣言したメルドの札）[{ card, kinds }]
            tricks: 0, brisques: 0,
            meldPoints: 0, sevenPoints: 0  // この配りで、メルドと切り札の7で得た点
        }));
        this.scores = [0, 0];
        this.round = 0;
        this.dealer = null;
        this.phase = 'play';         // play：札を出す / meld：トリックを取った人がメルドを選ぶ / end：終わり
        this.trump = null;
        this.trumpFace = null;       // 表向きの切り札（引かれたあとも覚えておく）
        this.trumpTakenBy = null;    // 表向きの切り札を引いた人
        this.stock = [];             // 山札（先頭が上。最後の1枚が表向きの切り札）
        this.trick = [];             // 場のトリック [{ seat, card }]
        this.played = [];            // この配りで出された札
        this.turn = null;
        this.lastWinner = null;      // 最後に取った人
        this.dealResult = null;      // 今の配りの結果（終わるまで null。次の配りが始まると消える）
        this.lastDeal = null;        // 最後に終わった配りの結果
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.quiet = false;          // true のあいだは、ログ・イベントを残さず、配りが終わったら止まる（CPU の読み用）
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 山札がなくなった（スートについて、勝てる札を出す決まり。メルドもできない）
    isStrict() {
        return this.stock.length === 0;
    }

    trumpCard() {
        return this.stock.length > 0 ? this.stock.at(-1) : null;
    }

    // 今操作が必要な人
    actors() {
        return this.phase !== 'end' && this.turn !== null ? [this.turn] : [];
    }

    // 出せる札（手札と場の札を合わせて）
    availableCards(seat) {
        const p = this.players[seat];
        return [...p.hand, ...p.table.map(t => t.card)];
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalCards(this.availableCards(seat), this.trick, this.trump, this.isStrict());
    }

    // トリックを取った人が、いま宣言できるメルド
    meldFor(seat) {
        return this.phase === 'meld' && seat === this.turn ? this.meldChoices(seat) : [];
    }

    meldChoices(seat) {
        const p = this.players[seat];
        return meldOptions(p.hand, p.table, this.trump);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (command.table !== undefined && typeof command.table !== 'boolean') return this.fail('操作が正しくありません');
        if (command.id !== undefined && typeof command.id !== 'string') return this.fail('操作が正しくありません');
        const handler = { play: this.play, meld: this.meld, skip: this.skip }[command.type];
        if (!handler.call(this, playerId, command)) return false;
        if (!this.quiet) {
            const recorded = { type: command.type };
            COMMAND_FIELDS[command.type].forEach(key => { if (command[key] !== undefined) recorded[key] = command[key]; });
            this.commands.push({ playerId, command: recorded });
        }
        return true;
    }

    // { type: 'play', card, table }：手番の人が1枚出す。同じ札が手札と場にあるとき、table: true で場の札を出す
    play(seat, { card, table = false }) {
        if (this.phase !== 'play') return this.fail('今は札を出せません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const player = this.players[seat];
        const inHand = player.hand.includes(card);
        const tableIndex = player.table.findIndex(t => t.card === card);
        if (!inHand && tableIndex < 0) return this.fail('持っていない札です');
        if (table && tableIndex < 0) return this.fail('場にその札はありません');
        if (!this.legalFor(seat).includes(card)) return this.fail(this.illegalReason(card));
        if (table || !inHand) player.table.splice(tableIndex, 1);
        else player.hand.splice(player.hand.indexOf(card), 1);
        this.trick.push({ seat, card });
        this.played.push(card);
        const dix = card === `7${this.trump}`;
        if (dix) {
            this.scores[seat] += DIX_POINTS;
            player.sevenPoints += DIX_POINTS;
        }
        this.emit({ type: 'play', seat, card, fromTable: table || !inHand, dix });
        if (dix) this.log(`${player.name}が切り札の7を出して${DIX_POINTS}点`);
        if (dix && this.scores[seat] >= this.options.target) return this.endGame(this.leader(seat));
        if (this.trick.length < PLAYERS) {
            this.turn = otherSeat(seat);
            return true;
        }
        this.finishTrick();
        return true;
    }

    // 出せない札を出そうとしたときの理由（山札がなくなったあとの決まり）
    illegalReason() {
        const led = suitOf(this.trick[0].card);
        const has = (suit) => this.availableCards(this.turn).some(c => suitOf(c) === suit);
        return has(led) ? `${SUIT_NAMES[led]}を出します（勝てる札があれば勝てる札）` : '切り札があれば、切り札を出します';
    }

    // { type: 'meld', id }：トリックを取った人が、メルドを1つ宣言する
    meld(seat, { id }) {
        if (this.phase !== 'meld') return this.fail('今はメルドを宣言できません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const player = this.players[seat];
        const def = meldDefs(this.trump).find(d => d.id === id);
        const resolved = def ? resolveMeld(def, player.hand, player.table) : null;
        if (!def || !resolved) return this.fail('そのメルドは宣言できません');
        resolved.fromHand.forEach(card => player.hand.splice(player.hand.indexOf(card), 1));
        resolved.fromTable.forEach(i => player.table[i].kinds.push(def.kind));
        resolved.fromHand.forEach(card => player.table.push({ card, kinds: [def.kind] }));
        this.scores[seat] += def.points;
        player.meldPoints += def.points;
        this.emit({ type: 'meld', seat, id: def.id, name: def.name, points: def.points, cards: [...def.cards], fresh: [...resolved.fromHand] });
        this.log(`${player.name}が${this.meldText(def)}（${def.points}点）`);
        if (this.scores[seat] >= this.options.target) return this.endGame(this.leader(seat));
        return this.afterMeld();
    }

    // { type: 'skip' }：メルドを宣言しない
    skip(seat) {
        if (this.phase !== 'meld') return this.fail('今は宣言を見送れません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        this.emit({ type: 'skip', seat });
        return this.afterMeld();
    }

    meldText(def) {
        const suit = def.suit ? SUIT_NAMES[def.suit] : '';
        return def.kind === 'marriage' ? `${suit}の${def.name}` : def.kind === 'sequence' ? `${suit}の${def.name}` : def.name;
    }

    // 点の高い人（同点なら prefer の席。なければ席の若い人）
    leader(prefer = 0) {
        const [a, b] = this.scores;
        if (a === b) return prefer;
        return a > b ? 0 : 1;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        this.dealer = (FIRST_DEALER + this.round - 1) % PLAYERS;
        const deck = shuffle([...DECK], this.random);
        this.stock = deck.splice(HAND_SIZE * PLAYERS);
        this.trump = suitOf(this.stock.at(-1));
        this.trumpFace = this.stock.at(-1);
        this.trumpTakenBy = null;
        const leader = otherSeat(this.dealer);
        this.players[leader].hand = sortCards(deck.slice(0, HAND_SIZE), this.trump);
        this.players[this.dealer].hand = sortCards(deck.slice(HAND_SIZE), this.trump);
        this.players.forEach(p => { p.table = []; p.tricks = 0; p.brisques = 0; p.meldPoints = 0; p.sevenPoints = 0; });
        this.phase = 'play';
        this.trick = [];
        this.played = [];
        this.lastWinner = null;
        this.dealResult = null;
        this.turn = leader;
        const dix = this.trumpFace[0] === '7';
        if (dix) {
            this.scores[this.dealer] += DIX_POINTS;
            this.players[this.dealer].sevenPoints += DIX_POINTS;
        }
        this.emit({ type: 'deal', round: this.round, dealer: this.dealer, trumpCard: this.trumpCard(), dix });
        this.log(`第${this.round}回：親は${this.players[this.dealer].name}、切り札は${SUIT_NAMES[this.trump]}（表向きは${this.cardText(this.trumpCard())}）`);
        if (dix) this.log(`${this.players[this.dealer].name}は、表向きが切り札の7なので${DIX_POINTS}点`);
        if (dix && this.scores[this.dealer] >= this.options.target) this.endGame(this.dealer);
    }

    finishTrick() {
        const winner = trickWinner(this.trick, this.trump);
        const cards = this.trick.map(t => ({ ...t }));
        const brisques = cards.filter(t => isBrisque(t.card)).length;
        const player = this.players[winner];
        player.brisques += brisques;
        player.tricks++;
        this.trick = [];
        this.lastWinner = winner;
        this.emit({ type: 'trick', winner, cards, brisques });
        this.log(`${cards.map(t => `${this.players[t.seat].name} ${this.cardText(t.card)}`).join('、')} → ${player.name}が取った`);
        if (this.players.every(p => p.hand.length + p.table.length === 0)) return this.finishDeal(winner);
        this.turn = winner;
        // 山札があれば、取った人はメルドを宣言できる（できるメルドがあるときだけ、選ぶ番になる）
        if (this.stock.length > 0 && this.meldChoices(winner).length > 0) {
            this.phase = 'meld';
            return;
        }
        this.afterMeld();
    }

    // メルドのあと：山札があれば、取った人が先に引く。次は取った人が先に出す
    afterMeld() {
        const winner = this.lastWinner;
        const loser = otherSeat(winner);
        this.phase = 'play';
        if (this.stock.length > 0) {
            [winner, loser].forEach(seat => {
                const trumpTaken = this.stock.length === 1;
                const card = this.stock.shift();
                if (trumpTaken) this.trumpTakenBy = seat;
                this.players[seat].hand = sortCards([...this.players[seat].hand, card], this.trump);
                this.emit({ type: 'draw', seat, trumpTaken, card: trumpTaken ? card : null });
            });
        }
        this.turn = winner;
        return true;
    }

    // 1回の配りの終わり：ブリスクと最後のトリックの点を足す
    finishDeal(lastWinner) {
        const gain = this.players.map(p => p.brisques * BRISQUE_POINTS + (p.id === lastWinner ? LAST_TRICK_POINTS : 0));
        gain.forEach((g, seat) => { this.scores[seat] += g; });
        this.turn = null;
        this.dealResult = this.lastDeal = {
            round: this.round, lastWinner, gain, brisques: this.players.map(p => p.brisques), scores: [...this.scores],
            melds: this.players.map(p => p.meldPoints), sevens: this.players.map(p => p.sevenPoints)
        };
        this.emit({ type: 'dealEnd', ...this.dealResult });
        this.log(`第${this.round}回の終わり：${this.players.map((p, i) => `${p.name} +${gain[i]}`).join('、')}`);
        const [a, b] = this.scores;
        if (Math.max(a, b) >= this.options.target && a !== b) return this.endGame(a > b ? 0 : 1);
        if (!this.quiet) this.deal();
        return true;
    }

    endGame(winner) {
        this.phase = 'end';
        this.turn = null;
        this.winners = [winner];
        this.emit({ type: 'end', winners: [...this.winners], scores: [...this.scores] });
        this.log(`${this.players[winner].name}の勝ちです`);
        return true;
    }

    // ---- 道具 ----

    cardText(card) {
        return `${SUIT_NAMES[suitOf(card)]}の${rankLabel(card)}`;
    }

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            dealer: this.dealer,
            target: this.options.target,
            scores: [...this.scores],
            trump: this.trump,
            trumpCard: this.trumpCard(),
            trumpFace: this.trumpFace,
            trumpTakenBy: this.trumpTakenBy,
            stockCount: this.stock.length,
            lastWinner: this.lastWinner,
            strict: this.isStrict(),
            turn: this.turn,
            trick: this.trick.map(t => ({ ...t })),
            played: [...this.played],
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length + p.table.length, hidden: p.hand.length,
                table: p.table.map(t => ({ card: t.card, kinds: [...t.kinds] })), tricks: p.tricks, brisques: p.brisques,
                meldPoints: p.meldPoints, sevenPoints: p.sevenPoints
            }))
        };
    }

    // 手札は本人にしか見せないので、イベントには全員分を付けておき、ビューを作るときに本人の分だけにする
    emit(event) {
        if (this.quiet) return;
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState(), hands: this.players.map(p => [...p.hand]) });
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

    // CPU の読み用：今の配りを、見えない札（相手の手札と山札の中身）を決めて作り直した、記録を残さないゲーム
    // hands：席ごとの手札（場に出していない札）、stock：山札（先頭が上で、最後が表向きの切り札）
    static forSearch(state, hands, stock) {
        const game = Object.create(Game.prototype);
        game.options = { target: state.target };
        game.players = state.players.map((p, id) => ({
            id, name: p.name, isCPU: p.isCPU, hand: [...hands[id]], table: p.table.map(t => ({ card: t.card, kinds: [...t.kinds] })),
            tricks: p.tricks, brisques: p.brisques, meldPoints: p.meldPoints ?? 0, sevenPoints: p.sevenPoints ?? 0
        }));
        game.scores = [...state.scores];
        game.round = state.round;
        game.dealer = state.dealer;
        game.phase = state.phase;
        game.trump = state.trump;
        game.trumpFace = state.trumpFace;
        game.trumpTakenBy = state.trumpTakenBy;
        game.stock = [...stock];
        game.trick = state.trick.map(t => ({ ...t }));
        game.played = [...state.played];
        game.turn = state.turn;
        game.lastWinner = state.lastWinner ?? null;
        game.dealResult = null;
        game.winners = [];
        game.commands = [];
        game.logs = [];
        game.events = [];
        game.eventSeq = 0;
        game.lastError = null;
        game.quiet = true;
        return game;
    }
}
