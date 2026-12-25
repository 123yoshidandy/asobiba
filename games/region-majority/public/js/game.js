/**
 * 八郷合戦の進行（2〜4人）
 * - 回ごとに「人数＋2」枚の行動札が表になり、手番の順に1枚ずつ取って、駒を送り、効果を使う
 * - 次の回は、送る数の少ない札を取った人から（同じなら今の順）
 * - 3回ごとに決算。3回目の決算で終わり、点の多い人の勝ち（同点なら盤の駒の多い人）
 */
import BaseGame from './core.js';
import { createRandom, shuffle } from './random.js';
import { CARDS, REGION_COUNT, RESERVE, START_PIECES, cloneBoard, playCard, regionPoints } from './rules.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const ROUNDS_PER_PERIOD = 3;
export const PERIODS = 3;
export const ROUNDS = ROUNDS_PER_PERIOD * PERIODS;
export const COMMAND_FIELDS = { turn: ['card', 'place', 'effect'] };

const fullDeck = () => Object.entries(CARDS).flatMap(([id, c]) => Array(c.copies).fill(id));

export default class Game extends BaseGame {
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('2〜4人で遊びます');
        super(players, options.seed);
        this.options = { seed: this.seed };
        const n = players.length;
        const random = createRandom(this.seed);
        const board = {
            counts: Array.from({ length: REGION_COUNT }, () => Array(n).fill(0)),
            reserve: Array(n).fill(RESERVE - START_PIECES), scores: Array(n).fill(0),
            flags: Array(n).fill(null), fairs: Array(REGION_COUNT).fill(0)
        };
        const homes = shuffle([...Array(REGION_COUNT).keys()], random);
        for (let seat = 0; seat < n; seat++) board.counts[homes[seat]][seat] = START_PIECES;
        const first = Math.floor(random() * n);
        this.state = {
            ...board, round: 1, order: Array.from({ length: n }, (_, i) => (first + i) % n), turn: 0,
            deck: shuffle(fullDeck(), random), discard: [], shuffles: 0, market: [], result: null
        };
        this.deal();
    }

    deal() {
        const s = this.state;
        s.discard.push(...s.market.map(m => m.id));
        s.market = [];
        for (let i = 0; i < this.players.length + 2; i++) {
            if (!s.deck.length) {
                s.deck = shuffle(s.discard, createRandom((this.seed ^ Math.imul(++s.shuffles, 0x9E3779B1)) >>> 0));
                s.discard = [];
            }
            s.market.push({ id: s.deck.pop(), by: null });
        }
    }

    get current() {
        return this.isOver() ? null : this.state.order[this.state.turn];
    }

    legalActions() {
        if (this.isOver()) return [];
        return this.state.market.flatMap((m, card) => (m.by === null ? [{ type: 'turn', card, place: [], effect: {} }] : []));
    }

    apply(seat, command) {
        if (command.type !== 'turn') return '操作が正しくありません';
        const s = this.state;
        const slot = Number.isInteger(command.card) ? s.market[command.card] : undefined;
        if (!slot || slot.by !== null) return 'その札は選べません';
        const board = cloneBoard(s);
        const done = {};
        const error = playCard(board, seat, slot.id, command.place, command.effect, done);
        if (error) return error;
        Object.assign(s, board);
        slot.by = seat;
        this.emit({ type: 'turn', seat, round: s.round, card: slot.id, ...structuredClone(done) });
        if (++s.turn >= s.order.length) this.endRound();
        return { type: 'turn', card: command.card, ...done };
    }

    endRound() {
        const s = this.state;
        const sent = new Map(s.market.filter(m => m.by !== null).map(m => [m.by, CARDS[m.id].send]));
        s.order = [...s.order].sort((a, b) => sent.get(a) - sent.get(b));
        s.turn = 0;
        if (s.round % ROUNDS_PER_PERIOD === 0) this.score();
        if (s.round >= ROUNDS) return this.finish();
        s.round++;
        this.deal();
    }

    score() {
        const s = this.state;
        const regions = s.counts.map((_, r) => regionPoints(s, r));
        const gains = s.scores.map((_, seat) => regions.reduce((sum, points) => sum + points[seat], 0));
        s.scores = s.scores.map((v, seat) => v + gains[seat]);
        this.emit({ type: 'score', period: s.round / ROUNDS_PER_PERIOD, regions, gains, totals: [...s.scores] });
        s.flags = s.flags.map(() => null);
        s.fairs = s.fairs.map(() => 0);
    }

    onMap(seat) {
        return this.state.counts.reduce((sum, c) => sum + c[seat], 0);
    }

    finish() {
        const key = this.players.map((_, seat) => this.state.scores[seat] * 1000 + this.onMap(seat));
        const best = Math.max(...key);
        const winners = key.flatMap((v, seat) => (v === best ? [seat] : []));
        this.state.result = { winners };
        this.emit({ type: 'over', winners });
    }
}

const regionNames = (names, list) => {
    const count = new Map();
    for (const r of list) count.set(r, (count.get(r) ?? 0) + 1);
    return [...count].map(([r, k]) => `${names[r]}${k > 1 ? `×${k}` : ''}`).join('・');
};

export function turnText(e, names, regions) {
    const card = CARDS[e.card];
    const parts = [e.place.length ? `${regionNames(regions, e.place)}へ` : '送らず'];
    const effect = e.effect;
    if (effect.moves?.length) parts.push(effect.moves.map(([from, to, who]) => `${who === undefined ? '' : `${names[who]}の`}${regions[from]}→${regions[to]}`).join('、'));
    if (effect.region !== undefined) parts.push(`${regions[effect.region]}${effect.seat === undefined ? '' : `の${names[effect.seat]}を返す`}`);
    return `${names[e.seat]}「${card.name}」：${parts.join('／')}`;
}
