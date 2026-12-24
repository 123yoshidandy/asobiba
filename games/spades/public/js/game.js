/**
 * スペード（Spades）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'2C'・'TD'・'QS'・'AH'）。T は10。スートは C♣・D♦・S♠・H♥
 * 席は時計回りに 0→1→2→3。向かい合う席が組（0と2、1と3）
 *
 * ルール（アメリカのスペード。ジョーカーなしの52枚）
 * - 4人・2対2。52枚を13枚ずつ配る
 * - ビッド：親の左隣から時計回りに1人ずつ、取るつもりのトリック数（0〜13）を宣言する。0 はニル
 * - 組の目標：2人のビッドの合計（ニルは数えない）
 * - ビッドのあと、親の左隣が最初のトリックを始める。時計回りに1枚ずつ出す
 * - 出されたスートを持っていれば、それを出す。なければ何を出してもよい
 * - スペードが切り札。スペードが1枚でも出されて（割れて）いれば、スペードで始められる。割れる前は、
 *   スペードしか持っていないときだけ、スペードで始められる
 * - トリックを取るのは、スペードが出ていれば一番高いスペード、なければ最初のスートの一番高い札（A が最強）。取った人が次を始める
 * - 点数（ラウンドごと、組ごと）
 *   - 取ったトリックの合計が目標以上：目標×10点 ＋ 超過1トリックにつき1点（バッグ）
 *   - 足りない：目標×10点を引く
 *   - ニル：取ったトリックが0なら+100点、1つでも取れば−100点（組の目標とは別に数える）
 *   - バッグが10たまるごとに−100点（バッグは10減る）。バッグは組ごとにラウンドをまたいで数える
 * - 目標点（既定 500、250 も選べる）に先に着いた組の勝ち。両方が着いたら、点が高い組の勝ち（同点なら次のラウンドへ）
 *
 * 公式ルールにないので、次のように決めた
 * - ニルに失敗した人が取ったトリックは、その組のトリックに数える（相方の目標に足せる。超えればバッグ）
 * - 2人ともニルで目標が 0 の組は、目標の得点もバッグもなし（ニルの±100点だけ）
 * - 点が −200（目標が 250 のときは −100）以下になった組は負け（際限なく続かないように）。両方がそうなら、点が高い組の勝ち
 * - 50ラウンドで決まらなければ、点が高い組の勝ち。同点なら引き分け（全員が勝ち）
 * - ブラインドニル（配られた札を見ないで宣言する）は使わない
 *
 * 個人戦（options.solo）：組を作らず、4人がそれぞれ自分のビッド・点・バッグを持つ。数え方は同じで、
 * ニルの人は ±100 点だけ（失敗して取ったトリックは、点にもバッグにも数えない）。teams は席ごとの4つになる
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 4;
export const HAND_SIZE = 13;
export const TARGETS = [250, 500];
export const DEFAULT_TARGET = 500;
export const MAX_ROUNDS = 50;
export const BAG_LIMIT = 10;
export const BAG_PENALTY = 100;
export const NIL_BONUS = 100;
export const SUITS = ['C', 'D', 'S', 'H'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const TRUMP = 'S';
const MAX_LOGS = 200;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { bid: ['bid'], play: ['card'] };

export const suitOf = (card) => card[1];
export const rankOf = (card) => RANKS.indexOf(card[0]) + 2; // 2〜14
export const teamOf = (seat) => seat % 2;
export const partnerOf = (seat) => (seat + 2) % PLAYERS;
export const seatsOf = (team) => [team, team + 2];
// 点を数える単位（組。個人戦は1人ずつ）の番号と、その席
export const sideOf = (seat, solo) => (solo ? seat : teamOf(seat));
export const sidesOf = (solo) => (solo ? [[0], [1], [2], [3]] : [seatsOf(0), seatsOf(1)]);
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const normalizeTarget = (value) => (TARGETS.includes(Number(value)) ? Number(value) : DEFAULT_TARGET);
// この点以下になった組は負け
export const loseLine = (target) => (target <= 250 ? -100 : -200);

// 手札の並び（クラブ・ダイヤ・ハート・スペードの順に、小さい順。スペードを右端に置く）
const SORT_ORDER = ['C', 'D', 'H', 'S'];
export const sortCards = (cards) => [...cards].sort((a, b) => SORT_ORDER.indexOf(suitOf(a)) - SORT_ORDER.indexOf(suitOf(b)) || rankOf(a) - rankOf(b));

// 場の札 a が b に勝つか（led：最初のスート）
export function beats(a, b, led) {
    const sa = suitOf(a);
    const sb = suitOf(b);
    if (sa === sb) return rankOf(a) > rankOf(b);
    if (sa === TRUMP) return true;
    if (sb === TRUMP) return false;
    return sa === led && sb !== led;
}

// トリックを取る人
export function trickWinner(trick) {
    const led = suitOf(trick[0].card);
    return trick.reduce((best, t) => (beats(t.card, best.card, led) ? t : best)).seat;
}

// 出せる札。hand：手札、trick：場のトリック、broken：スペードが割れたか
export function legalCards(hand, trick, { broken }) {
    if (trick.length === 0) {
        if (broken) return [...hand];
        const others = hand.filter(c => suitOf(c) !== TRUMP);
        return others.length > 0 ? others : [...hand];
    }
    const led = suitOf(trick[0].card);
    const follow = hand.filter(c => suitOf(c) === led);
    return follow.length > 0 ? follow : [...hand];
}

// ラウンドの組ごと（個人戦は1人ずつ）の得点を数える（Game の外からも使えるように、状態を持たない形）
// bids：4席のビッド、tricks：4席の取ったトリック数、bags：組ごとの今のバッグ
export function scoreRound(bids, tricks, bags = [0, 0], solo = false) {
    return sidesOf(solo).map((seats, team) => {
        const contract = seats.filter(s => bids[s] > 0).reduce((sum, s) => sum + bids[s], 0);
        const taken = seats.reduce((sum, s) => sum + tricks[s], 0);
        const nils = seats.filter(s => bids[s] === 0).map(s => ({ seat: s, ok: tricks[s] === 0 }));
        let points = 0;
        let over = 0;
        if (contract > 0) {
            if (taken >= contract) {
                over = taken - contract;
                points += contract * 10 + over;
            } else {
                points -= contract * 10;
            }
        }
        nils.forEach(n => { points += n.ok ? NIL_BONUS : -NIL_BONUS; });
        let total = (bags[team] ?? 0) + over;
        let penalty = 0;
        while (total >= BAG_LIMIT) {
            total -= BAG_LIMIT;
            penalty += BAG_PENALTY;
        }
        return { team, contract, taken, nils, over, points: points - penalty, penalty, bags: total, made: contract === 0 || taken >= contract };
    });
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, target, solo }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        // 個人戦でないときは、記録に項目を足さない
        this.options = { seed, target: normalizeTarget(options.target), ...(options.solo ? { solo: true } : {}) };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], bid: null, tricks: 0
        }));
        this.teams = sidesOf(this.solo).map(() => ({ score: 0, bags: 0 }));
        this.round = 0;
        this.phase = 'bid';          // bid：ビッド / play：出す / end：終わり
        this.trick = [];             // 場のトリック [{ seat, card }]
        this.trickNo = 0;            // このラウンドで何回目のトリックか（1〜13）
        this.turn = null;
        this.broken = false;         // スペードが割れたか
        this.plays = [];             // このラウンドで出された札 [{ seat, card }]（出した順）
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.deal();
    }

    get solo() {
        return !!this.options.solo;
    }

    get target() {
        return this.options.target;
    }

    isOver() {
        return this.phase === 'end';
    }

    // このラウンドの親（配る席）。ビッドも最初のトリックも、親の左隣から
    dealer() {
        return (this.round - 1) % PLAYERS;
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'end' || this.turn === null ? [] : [this.turn];
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalCards(this.players[seat].hand, this.trick, { broken: this.broken });
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handler = { bid: { bid: this.bid }, play: { play: this.play } }[this.phase]?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'bid', bid }：手番の人がビッドする（0 はニル）
    bid(seat, { bid }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!Number.isInteger(bid) || bid < 0 || bid > HAND_SIZE) return this.fail(`ビッドは0〜${HAND_SIZE}です`);
        this.players[seat].bid = bid;
        this.emit({ type: 'bid', seat, bid });
        this.log(`${this.players[seat].name}は${bid === 0 ? 'ニル' : `${bid}`}`);
        const next = (seat + 1) % PLAYERS;
        if (this.players[next].bid !== null) this.startPlay();
        else this.turn = next;
        return true;
    }

    // { type: 'play', card }：手番の人が1枚出す
    play(seat, { card }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!this.players[seat].hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).includes(card)) return this.fail(this.whyIllegal(seat, card));
        const player = this.players[seat];
        player.hand.splice(player.hand.indexOf(card), 1);
        this.trick.push({ seat, card });
        this.plays.push({ seat, card });
        const breaks = suitOf(card) === TRUMP && !this.broken;
        if (breaks) this.broken = true;
        this.emit({ type: 'play', seat, card, breaks });
        if (this.trick.length < PLAYERS) {
            this.turn = (seat + 1) % PLAYERS;
            return true;
        }
        this.finishTrick();
        return true;
    }

    whyIllegal(seat, card) {
        if (this.trick.length === 0) return 'スペードはまだ割れていません';
        const led = suitOf(this.trick[0].card);
        if (suitOf(card) !== led && this.players[seat].hand.some(c => suitOf(c) === led)) return '出されたスートを出してください';
        return 'その札は出せません';
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => {
            p.hand = sortCards(deck.splice(0, HAND_SIZE));
            p.bid = null;
            p.tricks = 0;
        });
        this.trick = [];
        this.trickNo = 0;
        this.broken = false;
        this.plays = [];
        this.phase = 'bid';
        this.turn = (this.dealer() + 1) % PLAYERS;
        this.emit({ type: 'deal', round: this.round, hands: this.players.map(p => [...p.hand]) });
        this.log(`第${this.round}ラウンド`);
    }

    startPlay() {
        this.phase = 'play';
        this.trickNo = 1;
        this.turn = (this.dealer() + 1) % PLAYERS;
        this.emit({ type: 'lead', seat: this.turn });
    }

    finishTrick() {
        const winner = trickWinner(this.trick);
        this.players[winner].tricks++;
        this.emit({ type: 'trick', winner, cards: this.trick.map(t => ({ ...t })), trickNo: this.trickNo });
        this.trick = [];
        if (this.players[winner].hand.length > 0) {
            this.trickNo++;
            this.turn = winner;
            return;
        }
        this.finishRound();
    }

    // ラウンドの終わり：組ごとに得点とバッグを数える
    finishRound() {
        const bids = this.players.map(p => p.bid);
        const tricks = this.players.map(p => p.tricks);
        const results = scoreRound(bids, tricks, this.teams.map(t => t.bags), this.solo);
        results.forEach(r => {
            this.teams[r.team].score += r.points;
            this.teams[r.team].bags = r.bags;
        });
        this.turn = null;
        this.emit({ type: 'roundEnd', round: this.round, bids, tricks, results, scores: this.teams.map(t => t.score) });
        this.log(`第${this.round}ラウンドが終わりました`);
        const winner = this.decideWinner();
        if (winner !== null) return this.endGame(winner);
        this.deal();
    }

    // 終わりなら勝った組（引き分けは 'draw'）、続くなら null
    decideWinner() {
        if (this.solo) return this.decideSolo();
        const [a, b] = this.teams.map(t => t.score);
        const line = loseLine(this.target);
        const reached = [a, b].map(s => s >= this.target);
        if (reached[0] || reached[1]) {
            if (reached[0] && reached[1]) return a === b ? null : a > b ? 0 : 1;
            return reached[0] ? 0 : 1;
        }
        const lost = [a, b].map(s => s <= line);
        if (lost[0] || lost[1]) {
            if (lost[0] && lost[1]) return a === b ? 'draw' : a > b ? 0 : 1;
            return lost[0] ? 1 : 0;
        }
        if (this.round >= MAX_ROUNDS) return a === b ? 'draw' : a > b ? 0 : 1;
        return null;
    }

    // 個人戦：目標に着いた人がいれば、一番高い1人の勝ち（同点なら次のラウンドへ）。
    // 負けの線以下の人がいるか、50ラウンドになれば、一番高い人の勝ち（同点なら全員）
    decideSolo() {
        const scores = this.teams.map(t => t.score);
        const best = Math.max(...scores);
        const top = scores.flatMap((s, seat) => (s === best ? [seat] : []));
        if (best >= this.target) return top.length === 1 ? top : null;
        if (scores.some(s => s <= loseLine(this.target)) || this.round >= MAX_ROUNDS) return top;
        return null;
    }

    endGame(winner) {
        this.phase = 'end';
        // 組の番号・'draw'・個人戦の勝った席の一覧
        this.winners = Array.isArray(winner) ? winner : winner === 'draw' ? [0, 1, 2, 3] : seatsOf(winner);
        this.emit({ type: 'end', winners: [...this.winners], scores: this.teams.map(t => t.score) });
        const names = this.winners.map(id => this.players[id].name).join('と');
        this.log(this.winners.length === PLAYERS ? '引き分けです' : `${names}${this.solo ? '' : 'の組'}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            ...(this.solo ? { solo: true } : {}),
            round: this.round,
            dealer: this.round > 0 ? this.dealer() : 0,
            target: this.target,
            trickNo: this.trickNo,
            turn: this.turn,
            broken: this.broken,
            trick: this.trick.map(t => ({ ...t })),
            plays: this.plays.map(t => ({ ...t })),
            teams: this.teams.map(t => ({ ...t })),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, bid: p.bid, tricks: p.tricks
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
