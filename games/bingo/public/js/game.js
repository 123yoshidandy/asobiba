/**
 * ビンゴのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（玉の出る順とカードはシードから決まる）
 *
 * ルール
 * - 2〜6人。1人が1〜4枚のカード（5×5、中央はフリー）を持つ。カードの数字は、B列 1〜15・I列 16〜30・N列 31〜45・G列 46〜60・O列 61〜75
 * - 玉（1〜75）が、一定の間隔でひとつずつ出る（ガラガラ抽選機）。出たあとの数字だけ、自分のカードに印をつけられる
 *   印は手でつける（mark）。見逃しても、あとから出た数字に印をつけられるが、その間に先にそろえた人がいれば負ける。
 *   「自動で印をつける」を選ぶと、出た数字に、全員のカードの印が自動でつく
 * - 形がそろったら、「ビンゴ！」を宣言する（claim）。形（モード）は、line＝縦・横・斜めのどれか1本、corners＝四隅の4つ、blackout＝全部
 * - 最初に宣言した人が勝ち。宣言のあと、少しの間（CLAIM_WINDOW_MS）に宣言した人も同着で勝ち。その間は玉が出ない
 * - 宣言したのに、そろっていなければ「お手つき」。そのゲームの間は、もう宣言できない
 * - 75個の玉が出きっても、だれも宣言しなければ、勝者なしで終わる
 *
 * 時刻：操作には、始まりからのミリ秒 t を付ける（玉が出る時刻・CPU の動く時刻も、記録の t）。t は減らない。
 * ゲームは時計を持たず、「次に玉が出る時刻（drawDue）」「宣言の受け付けが終わる時刻（endDue）」を答えるだけ。
 * 時計を進めるのは、画面のコントローラーとサーバー（cpu-player.js の runUntil）
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { BALLS, CELLS, FREE_CELL, generateCells, freshMarks, completePatterns, needOf, normalizeMode, ballLabel } from './card.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const CARD_COUNTS = [1, 2, 3, 4];
export const DEFAULT_CARDS = 2;
export const normalizeCards = (cards) => (CARD_COUNTS.includes(cards) ? cards : DEFAULT_CARDS);

// 玉が出る間隔（ミリ秒）。形がやさしいほど、間隔を短くする
export const DRAW_MS = { line: 4800, corners: 3600, blackout: 3000 };
export const FIRST_DRAW_MS = 2500;      // 始めの玉が出るまで
export const CLAIM_WINDOW_MS = 1500;    // 最初の宣言から、同着の宣言を受け付ける間

export const normalizeLevel = createNormalizeLevel();

const MAX_LOGS = 200;
const MAX_EVENTS = 200;

// 操作の種類ごとに、記録する項目。draw と close は、時間で起きることの記録（席は何でもよい）
export const COMMAND_FIELDS = { draw: ['t'], mark: ['card', 'cell', 't'], claim: ['t'], close: ['t'] };

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, mode, cards, auto }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, mode: normalizeMode(options.mode), cards: normalizeCards(options.cards), auto: Boolean(options.auto) };
        const random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            fouled: false,        // お手つき（もう宣言できない）
            completedAt: null,    // 形がそろった時刻（そろっていなければ null）
            cards: []             // [{ cells: 数字25個（フリーは0）, marks: 印25個 }]
        }));
        for (const player of this.players) {
            for (let k = 0; k < this.options.cards; k++) player.cards.push({ cells: generateCells(random), marks: freshMarks() });
        }
        // 玉の出る順（これからの玉なので、ビューには入れない）
        this.deck = shuffle(Array.from({ length: BALLS }, (_, i) => i + 1), random);
        this.called = [];       // 出た玉（順）
        this.calledAt = [];     // 出た時刻
        this.lastT = 0;         // 最後の操作の時刻
        this.claims = [];       // 有効な宣言 [{ seat, t }]
        this.closeAt = null;    // 最初の宣言から、同着を待つのをやめる時刻
        this.phase = 'play';    // play・end
        this.winners = [];
        this.endT = null;
        this.endReason = null;  // bingo・empty
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    get interval() {
        return DRAW_MS[this.options.mode];
    }

    isOver() {
        return this.phase === 'end';
    }

    // 最後に出た玉の時刻（まだなら 0）
    get lastDrawT() {
        return this.calledAt.at(-1) ?? 0;
    }

    // 次に玉が出る時刻（出ないときは Infinity：宣言があった・玉が尽きた・終わった）
    drawDue() {
        if (this.phase === 'end' || this.claims.length > 0 || this.called.length >= BALLS) return Infinity;
        const base = this.called.length === 0 ? FIRST_DRAW_MS : this.lastDrawT + this.interval;
        return Math.max(base, this.lastT);
    }

    // 宣言の受け付けを終えて、勝敗を決める時刻（宣言があれば最初の宣言＋同着の間。玉が尽きていれば最後の玉のあと1つ分。なければ Infinity）
    endDue() {
        if (this.phase === 'end') return Infinity;
        if (this.claims.length > 0) return Math.max(this.closeAt, this.lastT);
        if (this.called.length >= BALLS) return Math.max(this.lastDrawT + this.interval, this.lastT);
        return Infinity;
    }

    // 席の、いちばん近いカードの「あと何マス」
    needOfSeat(seat) {
        const player = this.players[seat];
        return Math.min(...player.cards.map(card => needOf(card.marks, this.options.mode)));
    }

    // 席が宣言できる形（どれかのカードがそろっている）か
    hasBingo(seat) {
        return this.players[seat].cards.some(card => completePatterns(card.marks, this.options.mode).length > 0);
    }

    // 印をつけられる（出たのに、まだ印がないマス）の一覧 [{ card, cell, number }]
    markable(seat) {
        const out = [];
        this.players[seat]?.cards.forEach((card, c) => card.cells.forEach((number, cell) => {
            if (number > 0 && !card.marks[cell] && this.called.includes(number)) out.push({ card: c, cell, number });
        }));
        return out;
    }

    // playerId の操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        const player = Number.isInteger(playerId) ? this.players[playerId] : null;
        if (!player) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (typeof command.t !== 'number' || !Number.isFinite(command.t) || command.t < 0) return this.fail('時刻が正しくありません');
        const t = Math.max(Math.round(command.t), this.lastT);
        switch (command.type) {
            case 'draw': return this.draw(playerId, t);
            case 'mark': return this.mark(player, command, t);
            case 'claim': return this.claim(player, t);
            default: return this.close(playerId, t);
        }
    }

    // { type: 'draw', t }：次の玉を出す（時間でひとりでに起きる。オンラインの端末からは、待たずに出す早送りとして送れる）
    draw(seat, t) {
        if (this.called.length >= BALLS) return this.fail('もう玉は残っていません');
        if (this.claims.length > 0) return this.fail('宣言があったので、玉は出ません');
        const number = this.deck[this.called.length];
        this.called.push(number);
        this.calledAt.push(t);
        this.record(seat, { type: 'draw', t });
        this.log(`${this.called.length}個目：${ballLabel(number)}`);
        this.emit({ type: 'draw', number, index: this.called.length - 1, t, auto: this.options.auto });
        if (this.options.auto) {
            for (const player of this.players) {
                player.cards.forEach(card => card.cells.forEach((value, cell) => {
                    if (value === number) card.marks[cell] = true;
                }));
                this.noteCompleted(player, t);
            }
        }
        return true;
    }

    // { type: 'mark', card, cell, t }：自分のカードのマスに印をつける（出た数字だけ）
    mark(player, command, t) {
        if (this.options.auto) return this.fail('印は自動でつきます');
        const card = Number.isInteger(command.card) ? player.cards[command.card] : null;
        if (!card) return this.fail('カードが正しくありません');
        if (!Number.isInteger(command.cell) || command.cell < 0 || command.cell >= CELLS) return this.fail('マスが正しくありません');
        if (command.cell === FREE_CELL || card.marks[command.cell]) return this.fail('もう印がついています');
        const number = card.cells[command.cell];
        if (!this.called.includes(number)) return this.fail('まだ出ていない数字です');
        card.marks[command.cell] = true;
        this.record(player.id, { type: 'mark', card: command.card, cell: command.cell, t });
        this.emit({ type: 'mark', seat: player.id, card: command.card, cell: command.cell, number, t });
        this.noteCompleted(player, t);
        return true;
    }

    // { type: 'claim', t }：「ビンゴ！」を宣言する。そろっていれば有効、そろっていなければお手つき（宣言は受け付けるが、その人はもう宣言できない）
    claim(player, t) {
        if (player.fouled) return this.fail('お手つきをしたので、もう宣言できません');
        if (this.claims.some(c => c.seat === player.id)) return this.fail('もう宣言しています');
        this.record(player.id, { type: 'claim', t });
        if (this.hasBingo(player.id)) {
            this.claims.push({ seat: player.id, t });
            if (this.closeAt === null) this.closeAt = t + CLAIM_WINDOW_MS;
            this.log(`${player.name}：ビンゴ！`);
            this.emit({ type: 'claim', seat: player.id, t, closeAt: this.closeAt });
        } else {
            player.fouled = true;
            this.log(`${player.name}：お手つき（そろっていないのに宣言した）`);
            this.emit({ type: 'foul', seat: player.id, t });
        }
        return true;
    }

    // { type: 'close', t }：宣言の受け付けを終えて、勝敗を決める（時間でひとりでに起きる。端末からは早送りとして送れる）
    close(seat, t) {
        if (this.claims.length === 0 && this.called.length < BALLS) return this.fail('まだ終わりません');
        this.record(seat, { type: 'close', t });
        this.phase = 'end';
        this.endT = t;
        this.winners = this.claims.map(c => c.seat).sort((a, b) => a - b);
        this.endReason = this.winners.length > 0 ? 'bingo' : 'empty';
        const results = this.results();
        this.log(this.winners.length > 0
            ? `${this.winners.map(s => this.players[s].name).join('・')}の勝ちです（${this.called.length}個目の玉まで）`
            : 'だれもそろえられませんでした');
        this.emit({ type: 'end', winners: [...this.winners], reason: this.endReason, results, t });
        return true;
    }

    // ---- 順位 ----

    // 勝った人が1位（同着は全員1位）。ほかは、あと何マスでそろうかが少ない順（同じなら同順位）
    results() {
        const ranked = this.players.map(p => ({
            seat: p.id, need: this.needOfSeat(p.id), fouled: p.fouled, won: this.winners.includes(p.id)
        }));
        ranked.sort((a, b) => (a.won === b.won ? a.need - b.need || a.seat - b.seat : a.won ? -1 : 1));
        let rank = 0;
        let last = null;
        return ranked.map((r, i) => {
            const key = r.won ? 'w' : r.need;
            if (key !== last) rank = i + 1;
            last = key;
            return { ...r, rank };
        });
    }

    // ---- 道具 ----

    // 形がはじめてそろったときの時刻を残す（CPU が宣言するまでの間の計算に使う）
    noteCompleted(player, t) {
        if (player.completedAt === null && this.hasBingo(player.id)) player.completedAt = t;
    }

    record(seat, command) {
        this.commands.push({ playerId: seat, command: { ...command } });
        this.lastT = command.t;
    }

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
