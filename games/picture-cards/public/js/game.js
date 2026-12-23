/**
 * 絵札とりのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'QH'）。T は10。スートは C♣・D♦・S♠・H♥
 * 席は時計回りに 0→1→2→…
 *
 * 採ったルール（「絵札とり」は決まったルールの資料が見つからなかったので、次のとおりに決めた）
 * - 2〜4人。トランプ52枚（ジョーカーなし）。場に4枚を表向きに並べ、手札を5枚ずつ配り、残りを山札にする
 * - 手番：手札を1枚出す
 *   - 同じ数字の場札があれば、その場札を1枚取る。絵札（J・Q・K）は、絵札どうしなら数字がちがっても取れる
 *     取れる場札が何枚かあるときは、取る1枚を選ぶ。取れる場札があるときは、必ず取る（場に置くことはできない）
 *   - 取ったら、出した札と取った場札を、自分の取り札にする
 *   - 取れる場札がなければ、出した札は場に置く
 *   - そのあと、山札があれば1枚引いて手札に入れる（手札は5枚のまま。山札がなくなったら減っていく）
 * - 全員の手札がなくなったら終わり。場に残った札は、最後に札を取った人のものになる（だれも取っていなければ、だれのものでもない）
 * - 取り札の点：J=2・Q=3・K=4、A〜10=1（52枚の合計は76点）。点の合計が一番多い人の勝ち（同じなら、その全員が勝ち）
 *
 * 決めたこと
 * - 最初に出す人はシードで決める
 * - 山札から引いた札は、引いた本人だけに見せる（出した札は場に出るので全員に見える）
 * - 取り札は全員に見せる（何を取ったかを数えてよい）
 * - 場に同じ数字が何枚並んでもよい（取るのは1枚ずつ）
 */

import { createRandom, createSeed, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 5;
export const FIELD_SIZE = 4;
export const SUITS = ['C', 'D', 'S', 'H'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
const MAX_LOGS = 120;
const MAX_EVENTS = 80;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['card', 'target'] };

export const suitOf = (card) => card[1];
export const rankOf = (card) => RANKS.indexOf(card[0]) + 1; // A=1 … K=13
export const SUIT_NAMES = { C: 'クラブ', D: 'ダイヤ', S: 'スペード', H: 'ハート' };
export const rankLabel = (card) => (card[0] === 'T' ? '10' : card[0]);
export const cardName = (card) => `${SUIT_NAMES[suitOf(card)]}の${rankLabel(card)}`;
export const isFace = (card) => 'JQK'.includes(card[0]);
export const isCard = (card) => typeof card === 'string' && DECK.includes(card);
// 取り札にしたときの点
export const pointsOf = (card) => (isFace(card) ? { J: 2, Q: 3, K: 4 }[card[0]] : 1);
export const handPoints = (cards) => cards.reduce((sum, c) => sum + pointsOf(c), 0);

// 2枚が取り合える（同じ数字、または絵札どうし）か
export const matches = (a, b) => (isFace(a) && isFace(b)) || a[0] === b[0];
// card で取れる場札
export const matchesOn = (field, card) => field.filter(other => matches(other, card));

// 手札の並び（クラブ・ダイヤ・スペード・ハートの順に、小さい順）
export const sortCards = (cards) => [...cards].sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankOf(a) - rankOf(b));

// 設定を、決まった形に直す（知らない値は既定に）
export function normalizeOptions(options = {}) {
    return { seed: (options.seed ?? createSeed()) >>> 0 };
}

export default class Game {
    // players: [{ name, isCPU }]。options: { seed }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`${MIN_PLAYERS}〜${MAX_PLAYERS}人で遊びます`);
        this.options = normalizeOptions(options);
        this.random = createRandom(this.options.seed);
        this.players = players.map((p, id) => ({ id, name: p.name, isCPU: Boolean(p.isCPU), hand: [], captured: [], score: 0 }));
        this.phase = 'play';
        this.field = [];
        this.stock = [];
        this.turn = 0;
        this.lastCapture = null;   // 最後に札を取った席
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

    // 今操作する人
    actors() {
        return this.isOver() ? [] : [this.turn];
    }

    // seat が今できる操作の一覧
    legalFor(seat) {
        if (this.isOver() || seat !== this.turn) return [];
        return this.players[seat].hand.flatMap(card => {
            const targets = matchesOn(this.field, card);
            return targets.length === 0 ? [{ type: 'play', card, target: null }] : targets.map(target => ({ type: 'play', card, target }));
        });
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('相手の番です');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        const reason = this.check(playerId, recorded);
        if (reason) return this.fail(reason);
        this.commands.push({ seat: playerId, command: recorded });
        this.play(playerId, recorded);
        return true;
    }

    // 通らない操作なら理由を返す（状態は変えない）。取る札が1枚に決まるときは、command.target をそれに直す
    check(seat, command) {
        if (!isCard(command.card) || !this.players[seat].hand.includes(command.card)) return 'その札は手札にありません';
        const targets = matchesOn(this.field, command.card);
        if (targets.length === 0) {
            command.target = null;
            return null;
        }
        if (targets.length === 1) {
            command.target = targets[0];
            return null;
        }
        return targets.includes(command.target) ? null : '取る札を選んでください';
    }

    // ---- 進行 ----

    play(seat, { card, target }) {
        const player = this.players[seat];
        player.hand = player.hand.filter(c => c !== card);
        const took = [];
        if (target !== null) {
            this.field = this.field.filter(c => c !== target);
            player.captured.push(card, target);
            player.score += pointsOf(card) + pointsOf(target);
            this.lastCapture = seat;
            took.push(target);
        } else {
            this.field.push(card);
        }
        this.emit({ type: 'play', seat, card, took });
        this.log(`${player.name}：${cardName(card)}を出し、${took.length ? `${cardName(took[0])}を取った（${pointsOf(card) + pointsOf(target)}点）` : '場に置いた'}`);
        if (this.stock.length > 0) {
            const drawn = this.stock.pop();
            player.hand = sortCards([...player.hand, drawn]);
            this.emit({ type: 'draw', seat, card: drawn });
        }
        this.nextTurn(seat);
    }

    nextTurn(seat) {
        for (let i = 1; i <= this.players.length; i++) {
            const next = (seat + i) % this.players.length;
            if (this.players[next].hand.length > 0) {
                this.turn = next;
                return;
            }
        }
        this.finish();
    }

    deal() {
        const deck = shuffle([...DECK], this.random);
        this.field = deck.slice(0, FIELD_SIZE);
        this.players.forEach((p, i) => {
            p.hand = sortCards(deck.slice(FIELD_SIZE + i * HAND_SIZE, FIELD_SIZE + (i + 1) * HAND_SIZE));
        });
        this.stock = deck.slice(FIELD_SIZE + this.players.length * HAND_SIZE);
        this.turn = Math.floor(this.random() * this.players.length);
        this.emit({ type: 'deal', first: this.turn });
        this.log(`${this.players[this.turn].name}から始めます`);
    }

    // 場に残った札を、最後に札を取った人のものにして終える
    finish() {
        if (this.field.length > 0 && this.lastCapture !== null) {
            const player = this.players[this.lastCapture];
            const rest = [...this.field];
            player.captured.push(...rest);
            player.score += handPoints(rest);
            this.field = [];
            this.emit({ type: 'sweep', seat: this.lastCapture, cards: rest });
            this.log(`${player.name}が、場に残った${rest.length}枚（${handPoints(rest)}点）を取った`);
        }
        this.phase = 'end';
        const best = Math.max(...this.players.map(p => p.score));
        this.winners = this.players.filter(p => p.score === best).map(p => p.id);
        const winnerNames = this.winners.map(i => this.players[i].name).join('と');
        this.log(this.winners.length === 1 ? `${winnerNames}の勝ち` : this.winners.length === this.players.length ? '引き分け' : `${winnerNames}が同点で1位`);
        this.emit({ type: 'end', scores: this.players.map(p => p.score), winners: [...this.winners] });
    }

    // ---- 見せる状態・記録 ----

    // 全員に見せてよい状態（手札と山札の中身は入れない）
    publicState() {
        return {
            phase: this.phase,
            turn: this.turn,
            field: [...this.field],
            stock: this.stock.length,
            lastCapture: this.lastCapture,
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, captured: [...p.captured], score: p.score }))
        };
    }

    // イベントには、その時点の見せてよい状態と、各自の手札（ビューで本人の分だけにする）を付ける
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, hands: this.players.map(p => [...p.hand]), state: this.publicState() });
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

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: this.commands.map(entry => ({ seat: entry.seat, command: { ...entry.command } }))
        };
    }

    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach((entry, index) => {
            if (!game.applyCommand(entry.seat, entry.command)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}
