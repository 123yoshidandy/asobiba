/**
 * ページワンのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方と山札の混ぜ直しはシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'2C'・'TD'・'QS'・'AH'）。T は10。スートは C♣・D♦・S♠・H♥。ジョーカーは 'JK'
 * 席は時計回りに 0→1→2→…
 *
 * 採ったルール（ページワンは地方・家庭でルールの差が大きいので、次のとおりに決めた）
 * - 2〜5人。トランプ52枚に、ジョーカー1枚を足す（設定でジョーカーなしも選べる）。最初に4枚ずつ配り、残りを山札にする
 * - 親（最初に出す人）が1枚出す。ほかの人は時計回りに、親が出したのと同じスートを1枚ずつ出す
 * - 同じスートを持っていなければ、出せる札（同じスートか、ジョーカー）が出るまで山札から引く。出せる札が出たら、そのまま場に出す
 *   引いた、出せない札は手札に入る。山札がなくなったら、使い終わった札（場から取った札）を混ぜ直して山札にする。それでも引く札がなければ、その人は飛ばす
 * - 場の一番強い札を出した人が、場の札を取り（次の親になる）。強さは 2 < … < 10 < J < Q < K < A で、ジョーカーが最強
 *   ジョーカーは、いつでも出せる（同じスートを持っていても出してよい。同じスートがなくてジョーカーがあれば、引かずに出す）
 *   親がジョーカーを出したときは、ほかの人は何を出してもよい（引かない）。親がそのまま取る
 * - 手札が2枚のときに1枚出して、残りを1枚にするときに「ページワン」、最後の1枚を出すときに「ストップ」と宣言する
 *   宣言を忘れると、罰として山札から2枚引く（ストップを忘れて出した札は場に出たままで、そのうえで2枚引いて続ける。引く札がなくて手札が空のままなら、上がり）
 *   山札から引いて出した札には、宣言はいらない
 * - 手札をなくした人（ストップを宣言して最後の札を出した人）が出たら、そのラウンドはそこで終わり
 * - ラウンドの終わりに、残った手札の点を足す（A は1点、2〜10 はその数、J=11・Q=12・K=13、ジョーカー=15）。上がった人は0点
 * - 決めたラウンド数（1・3・5。既定は3）が終わったとき、点の合計が一番少ない人の勝ち（同じなら、その全員が勝ち）
 * - 次のラウンドの親は、席の順に回る
 *
 * 公式のルールがないので、次のように決めた
 * - 上がりが決まったら、場の札がそろっていなくても、すぐにそのラウンドを終える
 * - 1ラウンドが長引きすぎたとき（場の回数が200回を超えたとき）は、上がった人なしで終える（全員が残った手札の点を足す）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const HAND_SIZE = 4;
export const PENALTY_CARDS = 2;
export const DEFAULT_ROUNDS = 3;
export const ROUND_CHOICES = [1, 3, 5];
export const SUITS = ['C', 'D', 'S', 'H'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const JOKER = 'JK';
export const MAX_TRICKS = 200;
const MAX_LOGS = 200;
const MAX_EVENTS = 150;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['card', 'declare'], draw: [] };

export const isJoker = (card) => card === JOKER;
export const suitOf = (card) => (isJoker(card) ? null : card[1]);
export const rankOf = (card) => (isJoker(card) ? 15 : RANKS.indexOf(card[0]) + 2); // 2〜14、ジョーカーは15
// 手札に残ったときの点
export const pointsOf = (card) => {
    if (isJoker(card)) return 15;
    const rank = rankOf(card);
    return rank === 14 ? 1 : rank;
};
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));

// 手札の並び（クラブ・ダイヤ・スペード・ハートの順に、小さい順。ジョーカーは最後）
export const sortCards = (cards) => [...cards].sort((a, b) => {
    if (isJoker(a) || isJoker(b)) return (isJoker(a) ? 1 : 0) - (isJoker(b) ? 1 : 0);
    return SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankOf(a) - rankOf(b);
});

export const handPoints = (cards) => cards.reduce((sum, c) => sum + pointsOf(c), 0);

// 場の札を取る人。ジョーカーがあればジョーカー、なければ最初のスートの一番高いランク
export function trickWinner(trick) {
    const joker = trick.find(t => isJoker(t.card));
    if (joker) return joker.seat;
    const suit = suitOf(trick[0].card);
    return trick.filter(t => suitOf(t.card) === suit).reduce((best, t) => (rankOf(t.card) > rankOf(best.card) ? t : best)).seat;
}

// 出せる札。hand：手札、trick：場の札。空なら、山札から引く（場に札がないとき・ジョーカーで始まったときは、何でも出せる）
export function legalCards(hand, trick) {
    if (trick.length === 0 || isJoker(trick[0].card)) return [...hand];
    const suit = suitOf(trick[0].card);
    return hand.filter(c => isJoker(c) || suitOf(c) === suit);
}

export const normalizeOptions = (options = {}) => ({
    seed: (options.seed ?? createSeed()) >>> 0,
    rounds: ROUND_CHOICES.includes(Number(options.rounds)) ? Number(options.rounds) : DEFAULT_ROUNDS,
    joker: options.joker !== false
});

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rounds, joker }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        this.options = normalizeOptions(options);
        this.random = createRandom(this.options.seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [], score: 0
        }));
        this.round = 0;
        this.phase = 'play';         // play：出す / end：終わり
        this.stock = [];             // 山札（先頭から引く）
        this.discard = [];           // 使い終わった札（山札がなくなったら混ぜ直す）
        this.played = [];            // このラウンドで場に出た札（全員が見ている）
        this.trick = [];             // 場の札 [{ seat, card }]
        this.trickNo = 0;
        this.leader = 0;             // この場の親
        this.turn = null;
        this.roundWinner = null;
        this.winners = [];
        this.history = [];       // 終わったラウンドの { winner, added, remains }（最後の結果に出す。記録の再現で作り直す）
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
        return this.phase === 'play' ? [this.turn] : [];
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalCards(this.players[seat].hand, this.trick);
    }

    // 出せる札がなく、山札から引く番か
    mustDraw(seat) {
        return this.phase === 'play' && seat === this.turn && this.trick.length > 0 && this.legalFor(seat).length === 0;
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
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = key === 'declare' ? Boolean(command[key]) : command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'play', card, declare }：手番の人が手札から1枚出す。declare は「ページワン」「ストップ」の宣言
    play(seat, { card, declare }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!this.players[seat].hand.includes(card)) return this.fail('持っていない札です');
        if (!this.legalFor(seat).includes(card)) return this.fail(this.mustDraw(seat) ? '出せる札がありません。山札から引きます' : '親と同じスートを出してください');
        const remain = this.players[seat].hand.length - 1;
        const call = remain === 1 ? 'pageone' : remain === 0 ? 'stop' : null;
        const declared = call !== null && Boolean(declare);
        this.putCard(seat, card, { call: declared ? call : null });
        if (call !== null && !declared) {
            this.log(`${this.players[seat].name}は${call === 'pageone' ? 'ページワン' : 'ストップ'}を言い忘れました`);
            this.penalty(seat, call);
            // 引ける札がなくて手札が空のままなら、上がりとする
            if (this.players[seat].hand.length === 0) {
                this.finishRound(seat);
                return true;
            }
        } else if (call === 'stop') {
            this.finishRound(seat);
            return true;
        }
        this.advance(seat);
        return true;
    }

    // { type: 'draw' }：出せる札がないとき、出せる札が出るまで山札から引き、出せる札が出たらそのまま出す
    draw(seat) {
        if (!this.mustDraw(seat)) return this.fail(seat === this.turn ? '出せる札があります' : 'あなたの番ではありません');
        const player = this.players[seat];
        const drawn = [];
        let found = null;
        for (;;) {
            const card = this.takeFromStock();
            if (card === null) break;
            drawn.push(card);
            player.hand.push(card);
            if (legalCards([card], this.trick).length > 0) {
                found = card;
                break;
            }
        }
        player.hand = sortCards(player.hand);
        this.emit({ type: 'draw', seat, cards: drawn, count: drawn.length, found });
        if (found === null) {
            this.emit({ type: 'skip', seat });
            this.log(`${player.name}は引ける札がなく、飛ばされました`);
        } else {
            this.putCard(seat, found, { call: null, drawn: true });
        }
        this.advance(seat);
        return true;
    }

    // ---- 進行 ----

    // 手札から場へ1枚出す
    putCard(seat, card, { call, drawn = false }) {
        const player = this.players[seat];
        player.hand.splice(player.hand.indexOf(card), 1);
        this.trick.push({ seat, card });
        this.played.push(card);
        this.emit({ type: 'play', seat, card, drawn, call, remain: player.hand.length });
    }

    // 罰：山札から引く（宣言を忘れたとき）
    penalty(seat, kind) {
        const player = this.players[seat];
        const cards = [];
        for (let i = 0; i < PENALTY_CARDS; i++) {
            const card = this.takeFromStock();
            if (card === null) break;
            cards.push(card);
            player.hand.push(card);
        }
        player.hand = sortCards(player.hand);
        this.emit({ type: 'penalty', seat, kind, cards, count: cards.length });
    }

    // 山札から1枚引く。なければ使い終わった札を混ぜ直す。それでもなければ null
    takeFromStock() {
        if (this.stock.length === 0 && this.discard.length > 0) {
            this.stock = shuffle([...this.discard], this.random);
            this.discard = [];
            this.emit({ type: 'reshuffle' });
        }
        return this.stock.length > 0 ? this.stock.shift() : null;
    }

    // 次の人へ。ひとまわりしたら、場の札を取る人を決める
    advance(seat) {
        const next = (seat + 1) % this.count;
        if (next === this.leader) return this.finishTrick();
        this.turn = next;
    }

    finishTrick() {
        const winner = trickWinner(this.trick);
        this.discard.push(...this.trick.map(t => t.card));
        this.emit({ type: 'trick', winner, cards: this.trick.map(t => ({ ...t })), trickNo: this.trickNo });
        this.trick = [];
        this.trickNo++;
        this.leader = winner;
        this.turn = winner;
        if (this.trickNo > MAX_TRICKS) this.finishRound(null);
    }

    deal() {
        this.round++;
        const deck = shuffle(this.options.joker ? [...DECK, JOKER] : [...DECK], this.random);
        this.players.forEach(p => { p.hand = sortCards(deck.splice(0, HAND_SIZE)); });
        this.stock = deck;
        this.discard = [];
        this.played = [];
        this.trick = [];
        this.trickNo = 1;
        this.roundWinner = null;
        this.leader = (this.round - 1) % this.count;
        this.turn = this.leader;
        this.emit({ type: 'deal', round: this.round, leader: this.leader });
        this.log(`第${this.round}ラウンド`);
    }

    // ラウンドの終わり：残った手札の点を足す。winner が上がった人（null なら、上がった人なし）
    finishRound(winner) {
        const added = this.players.map(p => handPoints(p.hand));
        const remains = this.players.map(p => [...p.hand]);
        this.players.forEach((p, i) => { p.score += added[i]; });
        this.roundWinner = winner;
        this.turn = null;
        this.history.push({ winner, added, remains });
        this.emit({ type: 'roundEnd', round: this.round, winner, added, remains, scores: this.players.map(p => p.score) });
        this.log(winner === null ? `第${this.round}ラウンドは、上がった人なしで終わりました` : `${this.players[winner].name}が上がりました`);
        if (this.round >= this.options.rounds) return this.endGame();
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
            rounds: this.options.rounds,
            joker: this.options.joker,
            trickNo: this.trickNo,
            leader: this.leader,
            turn: this.turn,
            stock: this.stock.length,
            trick: this.trick.map(t => ({ ...t })),
            played: [...this.played],
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, score: p.score }))
        };
    }

    emit(event) {
        // hands は、画面が自分の手札を追いかけるための、その時点の全員の手札（ビューには本人の分だけを渡す）
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState(), hands: this.players.map(p => [...p.hand]) });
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
