/**
 * 花合わせ（八八花）の、3人用のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * ルール
 * - 3人。48枚から、手札7枚ずつ・場6枚を配り、残り21枚が山
 * - 手番（親から席の順）：手札を1枚出す。場に同じ月の札があれば合わせて取り、なければ場に置く。続けて山から1枚めくり、同じようにする
 *   - 同じ月の札が場に2枚あるときは、取る1枚を選ぶ。3枚あるときは、4枚まとめて取る
 * - 取った札で役ができたら（点が増えたら）、「続ける」で役を重ねるか、「上がる」で終えるかを選ぶ
 *   - 手札がもうなければ、そのまま上がる
 * - 上がった人が、役の点の合計を得る。7点以上は2倍。ほかの人が「続ける」を選んでいたら、さらに2倍
 * - だれも上がらずに全員の手札がなくなったら流れ（全員0点）
 * - 配ったときに、手札に同じ月が4枚（手四）ある人が1人だけなら、その人が6点を得て次の回へ（2人以上なら流れ）
 * - 1回・3回・5回戦。合計の点が多い人の勝ち
 *
 * 決めたこと
 * - 最初の親はシードで決める。次の親は上がった人。流れなら親はそのまま
 * - 場に同じ月が4枚並んだら、配り直す
 * - 菊に盃は、タネとしてだけ数える
 * - 上がった人だけが点を得る（ほかの人から点は引かない）。自分が続けたあとに自分で上がっても、2倍にはしない
 */

import { createRandom, createSeed, shuffle } from './random.js';
import { DECK, isCard, monthOf, cardName, sortCards } from './cards.js';
import { calcYaku, finalPoints, SPECIAL_POINTS } from './yaku.js';

export const PLAYERS = 3;
export const HAND_SIZE = 7;
export const FIELD_SIZE = 6;
export const ROUND_CHOICES = [1, 3, 5];
export const DEFAULT_ROUNDS = 3;
const MAX_LOGS = 200;
const MAX_EVENTS = 80;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { play: ['card', 'target'], pick: ['target'], koi: ['call'] };

export const SPECIAL_NAMES = { teshi: '手四' };

// 設定を、決まった形に直す（知らない値は既定に）
export function normalizeOptions(options = {}) {
    const rounds = ROUND_CHOICES.includes(Number(options.rounds)) ? Number(options.rounds) : DEFAULT_ROUNDS;
    return { seed: (options.seed ?? createSeed()) >>> 0, rounds };
}

// 配られた手札の役：同じ月が4枚なら手四
export function handSpecial(hand) {
    const counts = new Map();
    hand.forEach(card => counts.set(monthOf(card), (counts.get(monthOf(card)) ?? 0) + 1));
    return [...counts.values()].includes(4) ? 'teshi' : null;
}

export const matchesOn = (field, card) => field.filter(other => monthOf(other) === monthOf(card));

export default class Game {
    // players: [{ name, isCPU }]。options: { seed, rounds }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('3人で遊びます');
        this.options = normalizeOptions(options);
        this.random = createRandom(this.options.seed);
        this.players = players.map((p, id) => ({ id, name: p.name, isCPU: Boolean(p.isCPU), hand: [], captured: [], score: 0, koi: 0 }));
        this.round = 0;
        this.dealer = Math.floor(this.random() * PLAYERS);
        this.turn = this.dealer;
        this.phase = 'play';
        this.field = [];
        this.stock = [];
        this.pending = null;     // めくった札で、取る札を選ぶのを待っている：{ card, targets }
        this.baseline = Array(PLAYERS).fill(0);  // 最後に「続ける」を選んだときの役の点
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.startRound();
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
        if (this.phase === 'play') {
            return this.players[seat].hand.flatMap(card => {
                const matches = matchesOn(this.field, card);
                return matches.length === 2 ? matches.map(target => ({ type: 'play', card, target })) : [{ type: 'play', card, target: null }];
            });
        }
        if (this.phase === 'pick') return this.pending.targets.map(target => ({ type: 'pick', target }));
        return [{ type: 'koi', call: true }, { type: 'koi', call: false }];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('相手の番です');
        if (command.type !== this.phase) return this.fail('今はその操作はできません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        const reason = this.check(playerId, recorded);
        if (reason) return this.fail(reason);
        this.commands.push({ seat: playerId, command: recorded });
        this[recorded.type](playerId, recorded);
        return true;
    }

    // 通らない操作なら理由を返す（状態は変えない）
    check(seat, command) {
        if (command.type === 'play') {
            if (!isCard(command.card) || !this.players[seat].hand.includes(command.card)) return 'その札は手札にありません';
            const matches = matchesOn(this.field, command.card);
            if (matches.length === 2 && !matches.includes(command.target)) return '取る札を選んでください';
            if (matches.length !== 2) command.target = null;
            return null;
        }
        if (command.type === 'pick') return this.pending.targets.includes(command.target) ? null : '取る札を選んでください';
        return typeof command.call === 'boolean' ? null : '今はその操作はできません';
    }

    // ---- 操作 ----

    play(seat, { card, target }) {
        const player = this.players[seat];
        player.hand = player.hand.filter(c => c !== card);
        const took = this.capture(seat, card, target);
        this.emit({ type: 'play', seat, card, took });
        this.log(`${player.name}：${cardName(card)}を出し、${took.length ? `${took.map(cardName).join('・')}を取った` : '場に置いた'}`);
        this.flip(seat);
    }

    // 山から1枚めくる。同じ月が場に2枚あれば、選ぶのを待つ
    flip(seat) {
        const card = this.stock.pop();
        const matches = matchesOn(this.field, card);
        if (matches.length === 2) {
            this.pending = { card, targets: matches };
            this.phase = 'pick';
            this.emit({ type: 'draw', seat, card, took: [], waiting: true });
            return;
        }
        const took = this.capture(seat, card, null);
        this.emit({ type: 'draw', seat, card, took, waiting: false });
        this.logDraw(seat, card, took);
        this.afterTurn(seat);
    }

    pick(seat, { target }) {
        const { card } = this.pending;
        this.pending = null;
        const took = this.capture(seat, card, target);
        this.emit({ type: 'take', seat, card, took });
        this.logDraw(seat, card, took);
        this.afterTurn(seat);
    }

    koi(seat, { call }) {
        const player = this.players[seat];
        if (!call) return this.finishRound({ winner: seat, reason: 'agari' });
        player.koi++;
        this.baseline[seat] = this.baseOf(seat);
        this.emit({ type: 'koi', seat });
        this.log(`${player.name}：続ける`);
        this.nextTurn(seat);
    }

    // ---- 進行 ----

    // 札を場に合わせる。取った場の札を返す（取れなければ場に置いて、空の配列）
    capture(seat, card, target) {
        const matches = matchesOn(this.field, card);
        if (matches.length === 0) {
            this.field.push(card);
            return [];
        }
        const took = matches.length === 2 ? [target] : matches;
        this.field = this.field.filter(c => !took.includes(c));
        this.players[seat].captured.push(card, ...took);
        return took;
    }

    baseOf(seat) {
        return calcYaku(this.players[seat].captured).reduce((sum, yaku) => sum + yaku.points, 0);
    }

    // 手番の終わり：役が増えていたら、続けるか上がるかを選ぶ
    afterTurn(seat) {
        const player = this.players[seat];
        const base = this.baseOf(seat);
        if (base > this.baseline[seat]) {
            const yaku = calcYaku(player.captured);
            this.emit({ type: 'yaku', seat, yaku, base });
            this.log(`${player.name}に役：${yaku.map(y => `${y.name}（${y.points}点）`).join('・')}`);
            if (player.hand.length === 0) return this.finishRound({ winner: seat, reason: 'agari' });
            this.phase = 'koi';
            return;
        }
        this.nextTurn(seat);
    }

    nextTurn(seat) {
        const next = (seat + 1) % PLAYERS;
        if (this.players[next].hand.length === 0) return this.finishRound({ winner: null, reason: 'draw' });
        this.turn = next;
        this.phase = 'play';
    }

    startRound() {
        this.round++;
        let deck;
        do {
            deck = shuffle([...DECK], this.random);
        } while ([...new Set(deck.slice(0, FIELD_SIZE).map(monthOf))].some(month => deck.slice(0, FIELD_SIZE).filter(c => monthOf(c) === month).length === 4));
        this.field = deck.slice(0, FIELD_SIZE);
        this.players.forEach((p, i) => {
            p.hand = sortCards(deck.slice(FIELD_SIZE + i * HAND_SIZE, FIELD_SIZE + (i + 1) * HAND_SIZE));
            p.captured = [];
            p.koi = 0;
        });
        this.stock = deck.slice(FIELD_SIZE + PLAYERS * HAND_SIZE);
        this.baseline = Array(PLAYERS).fill(0);
        this.pending = null;
        this.turn = this.dealer;
        this.phase = 'play';
        this.emit({ type: 'deal', round: this.round, dealer: this.dealer });
        this.log(`第${this.round}回戦。親は${this.players[this.dealer].name}`);
        // 手四：1人だけなら、その人の6点。2人以上なら流れ
        const specials = this.players.map(p => handSpecial(p.hand));
        const holders = specials.flatMap((special, seat) => (special ? [seat] : []));
        if (holders.length > 0) {
            const winner = holders.length === 1 ? holders[0] : null;
            this.finishRound({ winner, reason: winner === null ? 'draw' : 'teshi', specials });
        }
    }

    finishRound({ winner, reason, specials = null }) {
        const added = Array(PLAYERS).fill(0);
        let detail = { yaku: [], base: 0, seven: false, koiBack: false, mult: 1, points: 0 };
        if (reason === 'agari') {
            const yaku = calcYaku(this.players[winner].captured);
            const others = this.players.filter(p => p.id !== winner);
            detail = { yaku, ...finalPoints(yaku.reduce((sum, y) => sum + y.points, 0), others.some(p => p.koi > 0)) };
        } else if (winner !== null) {
            detail = { ...detail, base: SPECIAL_POINTS, points: SPECIAL_POINTS };
        }
        if (winner !== null) {
            added[winner] = detail.points;
            this.players[winner].score += detail.points;
            this.dealer = winner;
        }
        const names = this.players.map(p => p.name);
        if (reason === 'agari') this.log(`${names[winner]}の上がり：${detail.points}点${detail.mult > 1 ? `（${detail.base}点の${detail.mult}倍）` : ''}`);
        else if (winner !== null) this.log(`${names[winner]}の${SPECIAL_NAMES[reason]}：${detail.points}点`);
        else this.log(specials ? '手札に手四の人が2人以上いて、流れ' : '流れ（だれも上がらなかった）');
        this.phase = 'roundEnd';
        // 配られた手札の役で決まった回は、その札も知らせる
        const hand = specials && winner !== null ? this.players[winner].hand : [];
        const shown = reason === 'teshi' ? hand.filter(c => hand.filter(o => monthOf(o) === monthOf(c)).length === 4) : [...hand];
        this.emit({ type: 'roundEnd', round: this.round, winner, reason, specials, shown, ...detail, added, scores: this.players.map(p => p.score) });
        if (this.round >= this.options.rounds) return this.endGame();
        this.startRound();
    }

    endGame() {
        this.phase = 'end';
        const best = Math.max(...this.players.map(p => p.score));
        this.winners = this.players.filter(p => p.score === best).map(p => p.id);
        const winnerNames = this.winners.map(i => this.players[i].name).join('と');
        this.log(this.winners.length === 1 ? `${winnerNames}の勝ち` : this.winners.length === this.players.length ? '引き分け' : `${winnerNames}が同点で1位`);
        this.emit({ type: 'end', scores: this.players.map(p => p.score), winners: [...this.winners] });
    }

    // ---- 見せる状態・記録 ----

    // 全員に見せてよい状態（手札と山の中身は入れない）
    publicState() {
        return {
            round: this.round,
            rounds: this.options.rounds,
            phase: this.phase,
            turn: this.turn,
            dealer: this.dealer,
            field: [...this.field],
            stockCount: this.stock.length,
            pending: this.pending ? { card: this.pending.card, targets: [...this.pending.targets] } : null,
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, handCount: p.hand.length, captured: [...p.captured], score: p.score, koi: p.koi }))
        };
    }

    // イベントには、その時点の見せてよい状態と、各自の手札（ビューで本人の分だけにする）を付ける
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, hands: this.players.map(p => [...p.hand]), state: this.publicState() });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    logDraw(seat, card, took) {
        this.log(`${this.players[seat].name}：山から${cardName(card)}。${took.length ? `${took.map(cardName).join('・')}を取った` : '場に置いた'}`);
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
