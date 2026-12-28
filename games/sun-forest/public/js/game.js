/**
 * フォトシンセシスの進行（2〜4人）
 * - はじめに、外周へ小さい木を1本ずつ、2巡置く
 * - 日の位置ごとに1巡：影に入っていない木が高さの分の光を生み、順に番を行う。全員が番を終えると日が次の位置へ移り、先の人が替わる
 * - 番では光を使って、何度でも：仕入れる・種をまく・育てる・大きい木を切って点にする。1つのマスは番に1回だけ
 * - 日が3周（18回）したら終わり。取った点と、残りの光3につき1点の合計が多い人の勝ち
 */
import BaseGame from './core.js';
import { createRandom } from './random.js';
import { CELLS, ringOf, leafOf, distance, incomeOf } from './board.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const ROUNDS = 18;
export const MAX_LIGHT = 20;
export const PRICES = [[1, 1, 2, 2], [2, 2, 3, 3], [3, 3, 4], [4, 5]];
export const GROW_COST = [1, 2, 3];
export const COLLECT_COST = 4;
export const SIZE_NAMES = ['種', '小の木', '中の木', '大の木'];
export const COMMAND_FIELDS = { place: ['cell'], buy: ['size'], seed: ['from', 'to'], grow: ['cell'], collect: ['cell'], pass: [] };
const TOKENS = [[14, 14, 13, 13, 13, 12, 12, 12, 12], [17, 16, 16, 14, 14, 13, 13], [19, 18, 18, 17, 17], [22, 21, 20]];

export default class Game extends BaseGame {
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`${MIN_PLAYERS}〜${MAX_PLAYERS}人で遊びます`);
        super(players, options.seed);
        this.options = { seed: this.seed };
        const n = players.length;
        const first = Math.floor(createRandom(this.seed)() * n);
        this.state = {
            phase: 'setup', first, turn: first, round: 0, placed: 0, done: 0,
            trees: Array(CELLS.length).fill(null),
            used: [],                                    // この番にもう使ったマス
            seats: players.map(() => ({ light: 0, store: [4, 4, 3, 2], avail: [2, 4, 1, 0], points: 0, collected: 0 })),
            tokens: TOKENS.map((stack, i) => (i === 3 && n === 2 ? [] : [...stack])),
            result: null
        };
    }

    get current() {
        return this.isOver() ? null : this.state.turn;
    }

    get sun() {
        return this.state.round % 6;
    }

    priceOf(seat, size) {
        const count = this.state.seats[seat].store[size];
        return count ? PRICES[size][PRICES[size].length - count] : null;
    }

    // このマスを切ったときに取れる点（土の良い山が空なら、下の山）
    tokenAt(cell) {
        for (let level = leafOf(cell) - 1; level >= 0; level--) if (this.state.tokens[level].length) return this.state.tokens[level][0];
        return 0;
    }

    // 今の番の人にできる操作
    legalActions() {
        if (this.isOver()) return [];
        const s = this.state;
        const seat = s.turn;
        const list = [];
        if (s.phase === 'setup') {
            s.trees.forEach((t, cell) => { if (!t && ringOf(cell) === 3) list.push({ type: 'place', cell }); });
            return list;
        }
        const me = s.seats[seat];
        for (let size = 0; size < 4; size++) {
            const price = this.priceOf(seat, size);
            if (price !== null && price <= me.light) list.push({ type: 'buy', size });
        }
        s.trees.forEach((tree, cell) => {
            if (!tree || tree.seat !== seat || s.used.includes(cell)) return;
            if (tree.size < 3 && me.light >= GROW_COST[tree.size] && me.avail[tree.size + 1] > 0) list.push({ type: 'grow', cell });
            if (tree.size === 3 && me.light >= COLLECT_COST) list.push({ type: 'collect', cell });
            if (tree.size > 0 && me.light >= 1 && me.avail[0] > 0) {
                s.trees.forEach((t, to) => {
                    if (!t && !s.used.includes(to) && distance(cell, to) <= tree.size) list.push({ type: 'seed', from: cell, to });
                });
            }
        });
        list.push({ type: 'pass' });
        return list;
    }

    apply(seat, command) {
        const legal = this.legalActions().find(a => a.type === command.type && (COMMAND_FIELDS[a.type] ?? []).every(k => a[k] === command[k]));
        if (!legal) return 'その操作はできません';
        const s = this.state;
        const me = s.seats[seat];
        const stow = (size) => { me.store[size] = Math.min(PRICES[size].length, me.store[size] + 1); };
        if (legal.type === 'place') {
            s.trees[legal.cell] = { seat, size: 1 };
            me.avail[1]--;
            s.placed++;
            this.emit({ type: 'place', seat, cell: legal.cell });
            if (s.placed === this.players.length * 2) {
                s.phase = 'play';
                s.turn = s.first;
                this.shine();
            } else {
                s.turn = (seat + 1) % this.players.length;
            }
        } else if (legal.type === 'buy') {
            me.light -= this.priceOf(seat, legal.size);
            me.store[legal.size]--;
            me.avail[legal.size]++;
            this.emit({ type: 'buy', seat, size: legal.size });
        } else if (legal.type === 'seed') {
            me.light -= 1;
            me.avail[0]--;
            s.trees[legal.to] = { seat, size: 0 };
            s.used.push(legal.from, legal.to);
            this.emit({ type: 'seed', seat, from: legal.from, to: legal.to });
        } else if (legal.type === 'grow') {
            const tree = s.trees[legal.cell];
            me.light -= GROW_COST[tree.size];
            me.avail[tree.size + 1]--;
            stow(tree.size);
            s.trees[legal.cell] = { seat, size: tree.size + 1 };
            s.used.push(legal.cell);
            this.emit({ type: 'grow', seat, cell: legal.cell, size: tree.size + 1 });
        } else if (legal.type === 'collect') {
            me.light -= COLLECT_COST;
            let points = 0;
            for (let level = leafOf(legal.cell) - 1; level >= 0; level--) {
                if (!s.tokens[level].length) continue;
                points = s.tokens[level].shift();
                break;
            }
            me.points += points;
            me.collected++;
            stow(3);
            s.trees[legal.cell] = null;
            s.used.push(legal.cell);
            this.emit({ type: 'collect', seat, cell: legal.cell, points });
        } else {
            this.endTurn();
        }
        return Object.fromEntries(['type', ...COMMAND_FIELDS[legal.type]].map(k => [k, legal[k]]));
    }

    shine() {
        const s = this.state;
        const light = incomeOf(s.trees, this.sun, this.players.length);
        s.seats.forEach((me, seat) => { me.light = Math.min(MAX_LIGHT, me.light + light[seat]); });
        this.emit({ type: 'shine', round: s.round, light });
    }

    endTurn() {
        const s = this.state;
        const n = this.players.length;
        s.used = [];
        s.done++;
        if (s.done < n) {
            s.turn = (s.turn + 1) % n;
            return;
        }
        s.done = 0;
        s.round++;
        if (s.round >= ROUNDS) {
            const scores = s.seats.map(me => me.points + Math.floor(me.light / 3));
            const trees = s.seats.map((_, seat) => s.trees.filter(t => t?.seat === seat).length);
            const rank = scores.map((v, i) => v * 100 + trees[i]);
            const best = Math.max(...rank);
            s.result = { winners: rank.flatMap((v, i) => (v === best ? [i] : [])), scores };
            this.emit({ type: 'over', winners: s.result.winners, scores });
            return;
        }
        s.first = (s.first + 1) % n;
        s.turn = s.first;
        this.shine();
    }
}

export const cellName = (cell) => (cell === undefined ? '' : ['まん中', '内側', '中ほど', '外周'][ringOf(cell)]);

export function eventText(e, names) {
    if (e.type === 'place') return `${names[e.seat]}が木を置いた`;
    if (e.type === 'buy') return `${names[e.seat]}が${SIZE_NAMES[e.size]}を仕入れた`;
    if (e.type === 'seed') return `${names[e.seat]}が種をまいた（${cellName(e.to)}）`;
    if (e.type === 'grow') return `${names[e.seat]}が${SIZE_NAMES[e.size]}に育てた（${cellName(e.cell)}）`;
    if (e.type === 'collect') return `${names[e.seat]}が大の木を切って${e.points}点`;
    if (e.type === 'shine') return `日が移った（${e.round + 1}回目）：${e.light.map((v, i) => `${names[i]} +${v}`).join('、')}`;
    return '';
}
