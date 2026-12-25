/**
 * 指令ロボレース：対局の進行（DOM に依存しない。ブラウザ・テスト・オンライン対戦のサーバーで共通）
 *
 * 毎回、各自に命令の札が8枚配られ、4枚を順に伏せて並べる。全員がそろったら1枚目から開いて動く
 * - 1枚ごとに、全員の札を順に実行する（動く順は、回と枚目で1席ずつ交代する）
 * - 全員が動いたあと、コンベアが運び、次の旗の上にいるロボットは旗を取る
 * - 旗をすべて順に取った人の勝ち（同じ枚目で複数なら、その全員）
 * - 上限（20回）に達したら、旗の多い人、同じなら次の旗に近い人の勝ち
 *
 * 配る札は、種と回と席から決まる（席ごとに別の山なので、自分の札からほかの人の札は分からない）
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { BOARDS, normalizeBoard } from './boards.js';
import { CARDS, applyCard, applyBelts, touchFlags, respawn, distanceToNext } from './rules.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 8;
export const REGISTERS = 4;
export const MAX_ROUNDS = 20;
export const DECK = { f1: 6, f2: 4, f3: 2, b1: 2, l: 4, r: 4, u: 2 };
export const COMMAND_FIELDS = { program: ['cards'] };
const MAX_LOGS = 100;

export function dealHand(seed, round, seat) {
    const random = createRandom((seed ^ Math.imul(round, 0x9E3779B1) ^ Math.imul(seat + 1, 0x85EBCA6B)) >>> 0);
    const deck = Object.entries(DECK).flatMap(([card, count]) => new Array(count).fill(card));
    return shuffle(deck, random).slice(0, HAND_SIZE);
}

const snapshot = (robots) => robots.map(r => [r.cell, r.dir, r.alive ? 1 : 0, r.flags]);

class Game {
    // players: [{ name, isCPU, cpuLevel }]、options: { seed, board }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { ...options, seed, board: normalizeBoard(options.board) };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.robots = this.players.map((_, i) => ({ cell: this.board.starts[i], dir: 0, alive: true, flags: 0, home: this.board.starts[i] }));
        this.round = 0;
        this.phase = 'play';        // play・end
        this.winners = [];
        this.lastRound = null;      // 直前の回の、開いた札と動き
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.newRound();
    }

    get board() {
        return BOARDS[this.options.board];
    }

    newRound() {
        this.round++;
        this.hands = this.players.map((_, i) => dealHand(this.options.seed, this.round, i));
        this.programs = this.players.map(() => null);
    }

    isOver() {
        return this.phase === 'end';
    }

    // まだ札を並べていない人（同時に並べるので、全員が並ぶ）
    actors() {
        return this.isOver() ? [] : this.programs.flatMap((p, i) => (p === null ? [i] : []));
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.players[seat]) return this.fail('参加していません');
        if (this.programs[seat] !== null) return this.fail('もう命令を決めています');
        const cards = command?.type === 'program' ? command.cards : null;
        const valid = Array.isArray(cards) && cards.length === REGISTERS && new Set(cards).size === REGISTERS
            && cards.every(i => Number.isInteger(i) && i >= 0 && i < HAND_SIZE);
        if (!valid) return this.fail('手札から4枚を選んでください');
        this.commands.push({ playerId: seat, command: { type: 'program', cards: [...cards] } });
        this.programs[seat] = cards.map(i => this.hands[seat][i]);
        if (this.actors().length === 0) this.resolve();
        return true;
    }

    // 回と枚目で、動き始める席を交代する
    moveOrder(register) {
        const n = this.players.length;
        const first = (this.round - 1 + register) % n;
        return Array.from({ length: n }, (_, i) => (first + i) % n);
    }

    // 全員がそろった：1枚ずつ開いて動かす
    resolve() {
        const { board, robots } = this;
        const goal = board.flags.length;
        const frames = [];
        const before = snapshot(robots);
        const record = (register, seat) => frames.push({ register, seat, robots: snapshot(robots) });
        let finished = false;
        for (let register = 0; register < REGISTERS && !finished; register++) {
            for (const seat of this.moveOrder(register)) {
                const card = this.programs[seat][register];
                applyCard(board, robots, seat, card, () => record(register, seat));
            }
            const carried = applyBelts(board, robots);
            const flagged = touchFlags(board, robots);
            if (carried || flagged) record(register, null);
            finished = robots.some(r => r.flags >= goal);
        }
        this.lastRound = { round: this.round, programs: this.programs.map(p => [...p]), before, frames };
        this.log(`第${this.round}回：旗 ${this.players.map((p, i) => `${p.name} ${robots[i].flags}`).join('・')}`);
        if (finished) return this.finish(robots.flatMap((r, i) => (r.flags >= goal ? [i] : [])));
        respawn(board, robots);
        if (this.round >= MAX_ROUNDS) return this.finish(this.leaders());
        this.newRound();
    }

    // 旗の多い人。同じなら、次の旗まで少ない枚数で着ける人
    leaders() {
        const scores = this.robots.map(r => r.flags * 1000 - distanceToNext(this.board, r));
        const best = Math.max(...scores);
        return scores.flatMap((s, i) => (s === best ? [i] : []));
    }

    finish(winners) {
        this.phase = 'end';
        this.winners = winners;
        this.programs = this.players.map(() => null);
        this.log(winners.length === 1 ? `${this.players[winners[0]].name}の勝ちです` : `${winners.map(i => this.players[i].name).join('・')}が1位で並びました`);
    }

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
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU, cpuLevel: p.cpuLevel })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}

export { CARDS };
export default Game;
