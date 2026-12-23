/**
 * ピッグ（Pig）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（出目はシードから決まる）
 *
 * ルール
 * - 2〜4人。手番では、サイコロを振るか、止めるかを選ぶ。振った目は、そのターンの点（積み上げた点）に足されていく
 * - 止める：そのターンの点を持ち点に足して、手番が移る。持ち点が目標に届いた人の勝ち（その場で終わる）
 * - 1が出たら（バスト）：そのターンの点は全部なくなり、手番が移る
 * - 変種（options.variant。タイトルで選ぶ）
 *   - intro（入門）：サイコロ1個・目標 50点
 *   - classic（ピッグ）：サイコロ1個・目標 100点
 *   - big（ビッグピッグ）：サイコロ2個・目標 100点
 *       2個とも2〜6：出目の合計がターンの点に入る（ゾロ目は合計の2倍）
 *       どちらか1個が1：バスト（そのターンの点がなくなる）
 *       2個とも1（スネークアイ）：そのターンの点に加えて、持ち点も全部なくなる
 *
 * 公式ルールが版によって違うので、次のように決めた（README にも書いた）
 * - 目標に届いたら、その場で勝ち（最後の一巡は設けない）。先に手番を行う人の有利は、広く遊ばれている遊び方どおり、そのままにしている
 * - 点がないうちは止められない（1回は振る）。目標に届く点がたまっても、勝つには「止める」を押す
 */

import { createRandom, createSeed } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
const MAX_LOGS = 200;
const MAX_EVENTS = 200;

export const VARIANTS = {
    intro: { label: '入門', dice: 1, target: 50 },
    classic: { label: 'ピッグ', dice: 1, target: 100 },
    big: { label: 'ビッグピッグ', dice: 2, target: 100 }
};
export const VARIANT_IDS = Object.keys(VARIANTS);
export const DEFAULT_VARIANT = 'classic';

// 古い・不明な値は、ふつうのピッグにする
export const normalizeVariant = (id) => (Object.hasOwn(VARIANTS, id) ? id : DEFAULT_VARIANT);

// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { roll: [], hold: [] };

/**
 * 振った目の判定。kind：
 *   score：1が出なかった（points がターンの点に入る）
 *   double：ビッグピッグのゾロ目（points は合計の2倍）
 *   bust：1が出た（ターンの点がなくなる）
 *   snake：ビッグピッグで2個とも1（ターンの点に加えて、持ち点もなくなる）
 */
export function scoreRoll(dice) {
    const ones = dice.filter(d => d === 1).length;
    if (dice.length === 2 && ones === 2) return { kind: 'snake', points: 0 };
    if (ones > 0) return { kind: 'bust', points: 0 };
    const sum = dice.reduce((s, d) => s + d, 0);
    if (dice.length === 2 && dice[0] === dice[1]) return { kind: 'double', points: sum * 2 };
    return { kind: 'score', points: sum };
}

// 変種のサイコロの全出目と、その判定ごとの確率（CPU の先読みで使う）
// { bust, snake, scores: [{ points, prob }]（点ごとにまとめる） }
export function outcomesOf(variant) {
    const { dice: n } = VARIANTS[normalizeVariant(variant)];
    const total = 6 ** n;
    let bust = 0;
    let snake = 0;
    const byPoints = new Map();
    for (let code = 0; code < total; code++) {
        const dice = [];
        let c = code;
        for (let i = 0; i < n; i++) {
            dice.push(1 + (c % 6));
            c = Math.floor(c / 6);
        }
        const r = scoreRoll(dice);
        if (r.kind === 'bust') bust += 1 / total;
        else if (r.kind === 'snake') snake += 1 / total;
        else byPoints.set(r.points, (byPoints.get(r.points) ?? 0) + 1 / total);
    }
    return { bust, snake, scores: [...byPoints.entries()].sort((a, b) => a[0] - b[0]).map(([points, prob]) => ({ points, prob })) };
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, variant, target（変種の目標を変えるとき）}
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const variant = normalizeVariant(options.variant);
        const target = Number.isInteger(options.target) && options.target > 0 ? options.target : VARIANTS[variant].target;
        this.options = { seed, variant, target };
        this.diceCount = VARIANTS[variant].dice;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, score: 0
        }));
        // 最初に動く席（options.firstSeat。既定は席0で、記録に入れない）。オンラインの部屋は対局ごとに引き直す
        this.firstSeat = Number.isInteger(options.firstSeat) && options.firstSeat > 0 && options.firstSeat < players.length ? options.firstSeat : 0;
        if (this.firstSeat) this.options.firstSeat = this.firstSeat;
        this.turn = this.firstSeat;
        this.round = 1;          // 何巡目か
        this.turnPoints = 0;     // このターンに積み上げた、まだ持ち点に入れていない点
        this.chips = [];         // このターンの1回ごとの点（積み上がる表示用）
        this.lastRoll = null;    // 直前に振った { seat, dice, kind, points }
        this.phase = 'play';     // play：振るか止めるか / end：終わり
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.emit({ type: 'turn', seat: this.turn, round: this.round });
    }

    get target() {
        return this.options.target;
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
        const handler = { roll: this.roll, hold: this.hold }[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = handler.call(this, playerId);
        if (!recorded) return false;
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'roll' }：サイコロを振る
    roll(seat) {
        const dice = Array.from({ length: this.diceCount }, () => 1 + Math.floor(this.random() * 6));
        const { kind, points } = scoreRoll(dice);
        const player = this.players[seat];
        this.lastRoll = { seat, dice: [...dice], kind, points };
        if (kind === 'bust' || kind === 'snake') {
            const lost = this.turnPoints;
            const lostTotal = kind === 'snake' ? player.score : 0;
            if (kind === 'snake') player.score = 0;
            this.emit({ type: 'roll', seat, dice: [...dice], kind, points: 0, turnPoints: 0, lost, lostTotal });
            this.log(kind === 'snake'
                ? `${player.name}：スネークアイ！ターンの${lost}点と、持ち点${lostTotal}点が全部なくなった`
                : `${player.name}：1が出た！${lost > 0 ? `ターンの${lost}点がなくなった` : ''}`);
            this.endTurn();
        } else {
            this.turnPoints += points;
            this.chips.push(points);
            this.emit({ type: 'roll', seat, dice: [...dice], kind, points, turnPoints: this.turnPoints, lost: 0, lostTotal: 0 });
        }
        return { type: 'roll' };
    }

    // { type: 'hold' }：止める。積み上げた点を持ち点に入れる。目標に届いたら勝ち
    hold(seat) {
        if (this.turnPoints <= 0) return this.fail('まだ点がありません。先に振ってください');
        const player = this.players[seat];
        const points = this.turnPoints;
        player.score += points;
        this.emit({ type: 'hold', seat, points, total: player.score });
        this.log(`${player.name}：${points}点を持ち点にした（合計 ${player.score}点）`);
        if (player.score >= this.options.target) this.endGame([seat]);
        else this.endTurn();
        return { type: 'hold' };
    }

    // ---- 進行 ----

    endTurn() {
        this.turnPoints = 0;
        this.chips = [];
        const next = (this.turn + 1) % this.players.length;
        if (next === this.firstSeat) this.round++;
        this.turn = next;
        this.emit({ type: 'turn', seat: this.turn, round: this.round });
    }

    results() {
        return this.players.map(p => ({ seat: p.id, total: p.score }));
    }

    endGame(winners) {
        this.phase = 'end';
        this.turnPoints = 0;
        this.chips = [];
        this.winners = [...winners];
        const results = this.results();
        this.emit({ type: 'end', winners: [...this.winners], results });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです（${this.players[this.winners[0]].score}点）`);
    }

    // ---- 道具 ----

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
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
