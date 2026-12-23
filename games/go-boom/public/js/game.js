/**
 * ゴー・ブーム（Go Boom）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'2C'・'TD'・'QS'・'AH'）。T は10。スートは C♣・D♦・S♠・H♥
 * 席は時計回りに 0→1→2→…
 *
 * ルール
 * - 2〜4人。52枚から、1人7枚を配る。残りは山札（伏せて置く）
 * - ラウンドの最初の人（ラウンドごとに1席ずつ回る）が、好きな札を1枚出して、トリックを始める
 * - 次の人から時計回りに、トリックの最初の札と同じスートか同じ数字の札を1枚出す
 * - 出せる札がなければ、出せる札が来るまで山札から1枚ずつ引く。山札がなくなったらパス
 * - 一巡したら、最初の札と同じスートで一番強い札（A が最強）を出した人がトリックを取り、次を始める
 * - 手札を先になくした人がラウンドの勝ち（トリックの途中でも、そこで終わる）。勝った人は0点、
 *   ほかの人は残りの札の点数を失点として足す（A＝1点、2〜10＝その数、J・Q・K＝10点）
 * - だれかの失点の合計が目標（50・100・150点。初めは100点）に達したら終わり。失点が一番少ない人の勝ち
 *
 * 公式のルールが版によって違うので、次のように決めた
 * - 引くのは、出せる札がないときだけ（出せるのに引くことはできない）
 * - 山札がなくなったときのパスは、自動で行う
 * - 失点が一番少ない人が複数いたら、その全員を勝ちとする
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 7;
export const TARGETS = [50, 100, 150];
export const DEFAULT_TARGET = 100;
export const SUITS = ['C', 'D', 'S', 'H'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const MAX_LOGS = 200;
const MAX_EVENTS = 150;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['card'], draw: [] };

export const suitOf = (card) => card[1];
export const rankOf = (card) => RANKS.indexOf(card[0]) + 2; // 2〜14（A が最強）
// 残りの札の失点：A＝1、2〜10＝その数、J・Q・K＝10
export const pointsOf = (card) => (card[0] === 'A' ? 1 : 'TJQK'.includes(card[0]) ? 10 : Number(card[0]));
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));

// 目標の点数（知らない値は100）
export const normalizeTarget = (value) => (TARGETS.includes(Number(value)) ? Number(value) : DEFAULT_TARGET);

// 手札の並び（クラブ・ダイヤ・スペード・ハートの順に、小さい順）
export const sortCards = (cards) => [...cards].sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankOf(a) - rankOf(b));

// 最初の札に出せる札か（同じスートか同じ数字）
export const matches = (card, lead) => suitOf(card) === suitOf(lead) || card[0] === lead[0];

// トリックを取る人（最初の札のスートで、一番高いランク）
export function trickWinner(trick) {
    const suit = suitOf(trick[0].card);
    return trick.filter(t => suitOf(t.card) === suit).reduce((best, t) => (rankOf(t.card) > rankOf(best.card) ? t : best)).seat;
}

// 出せる札。trick が空なら（始める人）手札のすべて
export function legalCards(hand, trick) {
    if (trick.length === 0) return [...hand];
    return hand.filter(c => matches(c, trick[0].card));
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, target, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.target = this.options.target;
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], score: 0, lacks: { suits: [], ranks: [] }
        }));
        this.round = 0;
        this.phase = 'play';         // play：遊んでいる / end：終わり
        this.stock = [];             // 山札（一番上が末尾）
        this.trick = [];             // 場のトリック [{ seat, card }]
        this.trickNo = 0;            // このラウンドで何回目のトリックか（1〜）
        this.acted = 0;              // このトリックで、出した（かパスした）人の数
        this.leader = 0;
        this.turn = null;
        this.played = [];            // このラウンドで出された札
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.deal();
    }

    get count() {
        return this.players.length;
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' && this.turn !== null ? [this.turn] : [];
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalCards(this.players[seat].hand, this.trick);
    }

    // 山札から引けるか（始める人は引けない。出せる札がないときだけ引ける）
    canDraw(seat) {
        return this.phase === 'play' && seat === this.turn && this.trick.length > 0
            && this.stock.length > 0 && this.legalFor(seat).length === 0;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handler = { play: this.play, draw: this.draw }[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'play', card }：手番の人が1枚出す
    play(seat, { card }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!this.players[seat].hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).includes(card)) return this.fail(this.whyIllegal());
        const player = this.players[seat];
        player.hand.splice(player.hand.indexOf(card), 1);
        this.trick.push({ seat, card });
        this.played.push(card);
        this.acted++;
        this.emit({ type: 'play', seat, card });
        if (player.hand.length === 0) {
            this.finishRound(seat);
            return true;
        }
        this.advance();
        return true;
    }

    // { type: 'draw' }：出せる札がないとき、山札から1枚引く
    draw(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (this.trick.length === 0) return this.fail('最初の札は、手札から出します');
        if (this.legalFor(seat).length > 0) return this.fail('出せる札があるので、引けません');
        if (this.stock.length === 0) return this.fail('山札がありません');
        const player = this.players[seat];
        const card = this.stock.pop();
        player.hand = sortCards([...player.hand, card]);
        // 引くまでの手札のことは、もうわからない。分かるのは、トリックの最初の札と同じスートと数字を持っていなかったことだけ
        const lead = this.trick[0].card;
        player.lacks = { suits: [suitOf(lead)], ranks: [lead[0]] };
        this.emit({ type: 'draw', seat, card });
        if (this.legalFor(seat).length === 0) this.settle();
        return true;
    }

    whyIllegal() {
        if (this.trick.length === 0) return 'その札は出せません';
        return '最初の札と同じスートか、同じ数字を出してください';
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => {
            p.hand = sortCards(deck.splice(0, HAND_SIZE));
            p.lacks = { suits: [], ranks: [] };
        });
        this.stock = deck;
        this.trick = [];
        this.trickNo = 1;
        this.acted = 0;
        this.played = [];
        this.leader = (this.round - 1) % this.count;
        this.turn = this.leader;
        this.emit({ type: 'deal', round: this.round, hands: this.players.map(p => [...p.hand]) });
        this.log(`第${this.round}ラウンド`);
    }

    // 1人が出し終えたあと、次の人へ。全員が済んだらトリックを閉じる
    advance() {
        if (this.acted >= this.count) return this.finishTrick();
        this.turn = (this.turn + 1) % this.count;
        this.settle();
    }

    // 手番の人が出せず、山札もなければ、自動でパスする
    settle() {
        while (this.trick.length > 0 && this.legalFor(this.turn).length === 0 && this.stock.length === 0) {
            const seat = this.turn;
            const lead = this.trick[0].card;
            const lacks = this.players[seat].lacks;
            if (!lacks.suits.includes(suitOf(lead))) lacks.suits.push(suitOf(lead));
            if (!lacks.ranks.includes(lead[0])) lacks.ranks.push(lead[0]);
            this.acted++;
            this.emit({ type: 'pass', seat });
            this.log(`${this.players[seat].name}はパス`);
            if (this.acted >= this.count) return this.finishTrick();
            this.turn = (this.turn + 1) % this.count;
        }
    }

    finishTrick() {
        const winner = trickWinner(this.trick);
        this.emit({ type: 'trick', winner, cards: this.trick.map(t => ({ ...t })), trickNo: this.trickNo });
        this.trick = [];
        this.trickNo++;
        this.acted = 0;
        this.leader = winner;
        this.turn = winner;
    }

    // ラウンドの終わり：手札をなくした人は0点。ほかの人は、残りの札の点数を足す
    finishRound(winner) {
        const added = this.players.map(p => (p.id === winner ? 0 : p.hand.reduce((s, c) => s + pointsOf(c), 0)));
        this.players.forEach((p, i) => { p.score += added[i]; });
        this.turn = null;
        this.emit({ type: 'roundEnd', round: this.round, winner, added, left: this.players.map(p => [...p.hand]), scores: this.players.map(p => p.score) });
        this.log(`第${this.round}ラウンド：${this.players[winner].name}が手札をなくしました`);
        if (this.players.some(p => p.score >= this.target)) return this.endGame();
        this.deal();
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
            phase: this.phase,
            round: this.round,
            target: this.target,
            trickNo: this.trickNo,
            turn: this.turn,
            leader: this.leader,
            trick: this.trick.map(t => ({ ...t })),
            played: [...this.played],
            drawCount: this.stock.length,
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, score: p.score,
                lacks: { suits: [...p.lacks.suits], ranks: [...p.lacks.ranks] }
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
