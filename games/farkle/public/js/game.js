/**
 * ファークル（Farkle）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（出目はシードから決まる）
 *
 * ルール（広く遊ばれている版に合わせた）
 * - 2〜4人。サイコロは6個。手番では、6個を振って、得点になる目を取り、続けるか止めるかを選ぶ
 * - 振ったサイコロの中から、得点になる目を1個以上取る（取る目は、すべてが得点の組み合わせに入っていること）
 *   - 続ける：残りのサイコロを振る。取った点は、そのターンの点に足される
 *   - 止める：そのターンの点を、自分の得点に足して、手番を終える
 *   - 6個すべてを取ったら（ホットダイス）、6個を振り直して続けられる（止めてもよい）
 * - 振って、得点になる目が1つもなかったら、ファークル：そのターンの点は全部消え、手番が移る
 * - 得点：
 *   - 1が1個 100点、5が1個 50点
 *   - 同じ目が3個：1は1000点、2は200点、3は300点、4は400点、5は500点、6は600点
 *   - 同じ目が4個 1000点、5個 2000点、6個 3000点
 *   - 1〜6のストレート（6個）1500点、3組のペア（6個。同じ目が2個ずつ3種類）1500点
 *   - 2種類の3個組は、3個組を2つ取ったものとして数える（例：2・2・2と6・6・6で、200＋600）
 * - 10000点（options.target）に届いた人が出たら、最後の一巡：ほかの人が1回ずつ手番を行い、そこで終わる。
 *   一番得点が高い人の勝ち。同点なら、その全員で勝ちを分け合う
 *
 * 公式ルールが版によって違うので、次のように決めた（README にも書いた）
 * - 得点板に載るための最低点（500点など）は、設けない。止める点にも下限はない
 * - ファークルが続いても、減点はしない
 * - 「先に届いた人の勝ち」だと先に手番を行う人が有利なので、届いた人が出たら、ほかの人に1回ずつ手番を回してから決める
 */

import { createSeed, createRandom } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const DICE = 6;
export const TARGET = 10000;
const MAX_LOGS = 200;
const MAX_EVENTS = 200;

export const TRIPLE = { 1: 1000, 2: 200, 3: 300, 4: 400, 5: 500, 6: 600 };
export const MANY = { 4: 1000, 5: 2000, 6: 3000 };
export const SINGLE = { 1: 100, 5: 50 };
export const STRAIGHT = 1500;
export const THREE_PAIRS = 1500;

// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { roll: [], take: ['keep', 'bank'], next: [] };

// 目ごとの個数（counts[1]〜counts[6]）
export function countsOf(dice) {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    dice.forEach(d => { counts[d]++; });
    return counts;
}

// 選んだサイコロ（values）の点数。すべての目が得点の組み合わせに入っているときだけ点数を返し、そうでなければ 0
export function scoreSet(values) {
    if (values.length === 0) return 0;
    const counts = countsOf(values);
    const faces = [1, 2, 3, 4, 5, 6].filter(f => counts[f] > 0);
    if (values.length === 6) {
        if (faces.length === 6) return STRAIGHT;
        if (faces.length === 3 && faces.every(f => counts[f] === 2)) return THREE_PAIRS;
    }
    let points = 0;
    for (const f of faces) {
        const n = counts[f];
        if (n >= 4) points += MANY[n];
        else if (n === 3) points += TRIPLE[f];
        else if (SINGLE[f]) points += SINGLE[f] * n;
        else return 0; // 得点にならない目が混じっている
    }
    return points;
}

// 位置の集合（ビットマスク）から、その位置のサイコロの目を取り出す
const valuesOfMask = (dice, mask) => dice.filter((_, i) => mask & (1 << i));

// 取れる組み合わせ（点数が付くもの）をすべて返す。[{ mask, points, count }]
export function takeOptions(dice) {
    const list = [];
    for (let mask = 1; mask < (1 << dice.length); mask++) {
        const points = scoreSet(valuesOfMask(dice, mask));
        if (points > 0) list.push({ mask, points, count: valuesOfMask(dice, mask).length });
    }
    return list;
}

// 得点になる目が1つでもあるか（なければファークル）
export const hasScore = (dice) => takeOptions(dice).length > 0;

// どれかの取り方に入れるサイコロの位置（画面で、得点にならない目を薄くするため）
export function scorableIndices(dice) {
    const mark = dice.map(() => false);
    takeOptions(dice).forEach(({ mask }) => dice.forEach((_, i) => { if (mask & (1 << i)) mark[i] = true; }));
    return mark;
}

// 位置の一覧（keep）を、ビットマスクにする。正しくなければ null
export function maskOf(keep, size) {
    if (!Array.isArray(keep) || keep.length === 0 || keep.length > size) return null;
    let mask = 0;
    for (const i of keep) {
        if (!Number.isInteger(i) || i < 0 || i >= size || (mask & (1 << i))) return null;
        mask |= 1 << i;
    }
    return mask;
}

// サイコロ i を押したあとの、選んでいる位置の一覧
// 同じ目が3個以上あって1個も選んでいなければ、まとめて選ぶ。選んでいるサイコロをもう一度押すと、その1個だけ外す
export function togglePick(dice, picked, i) {
    if (picked.includes(i)) return picked.filter(j => j !== i);
    const group = dice.map((v, j) => (v === dice[i] ? j : -1)).filter(j => j >= 0);
    const whole = group.length >= 3 && !group.some(j => picked.includes(j));
    return [...picked, ...(whole ? group : [i])];
}

// 最後の一巡で手番の人が追うべき点。最後の一巡でなければ null
// best はほかの人の最高点、total は今止めたときの自分の点。同点なら勝ちを分け合い、超えれば単独の勝ち
export function chaseInfo(view, pickedPoints = 0) {
    if (view.finalSeat === null || view.phase === 'end' || view.turn === null) return null;
    const best = Math.max(...view.players.filter(p => p.id !== view.turn).map(p => p.score));
    const total = view.players[view.turn].score + view.turnPoints + pickedPoints;
    return { best, total, tie: Math.max(0, best - total), lead: Math.max(0, best + 50 - total) };
}

// 直前の手番が「止める」で終わり、次の人がまだ振っていないときの、取った目と点。それ以外は null
export function lastBank(events) {
    const picked = [];
    let bank = null;
    for (let i = events.length - 1; i >= 0; i--) {
        const event = events[i];
        if (!bank) {
            if (event.type === 'roll') return null;
            if (event.type === 'take' && event.bank) {
                bank = { seat: event.seat, points: event.turnPoints };
                picked.unshift(...event.picked);
            }
        } else if (event.type === 'turn') {
            break;
        } else if (event.type === 'take') {
            picked.unshift(...event.picked);
        }
    }
    return bank && { ...bank, picked };
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, target }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const target = Number.isInteger(options.target) && options.target > 0 ? options.target : TARGET;
        this.options = { seed, target };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, score: 0
        }));
        // 最初に動く席（options.firstSeat。既定は席0で、記録に入れない）。オンラインの部屋は対局ごとに引き直す
        this.firstSeat = Number.isInteger(options.firstSeat) && options.firstSeat > 0 && options.firstSeat < players.length ? options.firstSeat : 0;
        if (this.firstSeat) this.options.firstSeat = this.firstSeat;
        this.turn = this.firstSeat;
        this.round = 1;              // 何巡目か
        this.dice = Array(DICE).fill(0); // 今のサイコロ（0 はまだ振っていない）
        this.held = [];              // このターンに取ったサイコロの目
        this.turnPoints = 0;         // このターンの、まだ得点に入れていない点
        this.phase = 'roll';         // roll：振る / choose：取る目を選ぶ / farkle：ファークル（「次へ」で手番が移る） / end：終わり
        this.finalSeat = null;       // 目標に届いた人の席（その人の次から一巡して終わる）
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.emit({ type: 'turn', seat: this.turn, round: this.round });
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
        const handler = { roll: this.roll, take: this.take, next: this.next }[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = handler.call(this, playerId, command);
        if (!recorded) return false;
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'roll' }：今のサイコロをすべて振る。得点になる目がなければファークル
    roll(seat) {
        if (this.phase !== 'roll') return this.fail('今は振れません');
        this.dice = this.dice.map(() => 1 + Math.floor(this.random() * 6));
        const farkle = !hasScore(this.dice);
        this.emit({ type: 'roll', seat, dice: [...this.dice], farkle });
        if (farkle) {
            this.phase = 'farkle';
            this.emit({ type: 'farkle', seat, lost: this.turnPoints });
            this.log(`${this.players[seat].name}：ファークル！${this.turnPoints > 0 ? `（${this.turnPoints}点が消えた）` : ''}`);
        } else {
            this.phase = 'choose';
        }
        return { type: 'roll' };
    }

    // { type: 'take', keep: [位置…], bank: boolean }：得点になる目を取り、続けて振る（bank: false）か、止めて得点にする（bank: true）
    take(seat, command) {
        if (this.phase !== 'choose') return this.fail('今は目を取れません');
        const mask = maskOf(command.keep, this.dice.length);
        if (mask === null) return this.fail('取るサイコロの指定が正しくありません');
        if (typeof command.bank !== 'boolean') return this.fail('続けるか止めるかを選んでください');
        const picked = valuesOfMask(this.dice, mask);
        const points = scoreSet(picked);
        if (points === 0) return this.fail('得点にならない目が入っています');
        const keep = this.dice.map((_, i) => i).filter(i => mask & (1 << i));
        const player = this.players[seat];
        this.turnPoints += points;
        this.held.push(...picked);
        const left = this.dice.length - picked.length;
        const hot = left === 0;
        this.emit({ type: 'take', seat, picked: [...picked], points, turnPoints: this.turnPoints, hot, bank: command.bank });
        if (command.bank) {
            player.score += this.turnPoints;
            this.emit({ type: 'bank', seat, points: this.turnPoints, total: player.score });
            this.log(`${player.name}：${this.turnPoints}点を得点にした（合計 ${player.score}点）`);
            if (this.finalSeat === null && player.score >= this.options.target) {
                this.finalSeat = seat;
                this.emit({ type: 'final', seat });
                this.log(`${player.name}が${this.options.target}点に届いた。ほかの人は、あと1回ずつ`);
            }
            this.endTurn();
        } else {
            if (hot) {
                this.held = [];
                this.emit({ type: 'hot', seat });
                this.log(`${player.name}：6個とも得点！6個を振り直す（このターン ${this.turnPoints}点）`);
            }
            this.dice = Array(hot ? DICE : left).fill(0);
            this.phase = 'roll';
        }
        return { type: 'take', keep, bank: command.bank };
    }

    // { type: 'next' }：ファークルを見届けて、手番を移す
    next() {
        if (this.phase !== 'farkle') return this.fail('今はその操作はできません');
        this.endTurn();
        return { type: 'next' };
    }

    // ---- 進行 ----

    endTurn() {
        this.dice = Array(DICE).fill(0);
        this.held = [];
        this.turnPoints = 0;
        this.phase = 'roll';
        const next = (this.turn + 1) % this.players.length;
        if (this.finalSeat !== null && next === this.finalSeat) {
            this.endGame();
            return;
        }
        if (next === this.firstSeat) this.round++;
        this.turn = next;
        this.emit({ type: 'turn', seat: this.turn, round: this.round });
    }

    results() {
        return this.players.map(p => ({ seat: p.id, total: p.score }));
    }

    endGame() {
        this.phase = 'end';
        const results = this.results();
        const best = Math.max(...results.map(r => r.total));
        this.winners = results.filter(r => r.total === best).map(r => r.seat);
        this.emit({ type: 'end', winners: [...this.winners], results });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです（${best}点）`);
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
