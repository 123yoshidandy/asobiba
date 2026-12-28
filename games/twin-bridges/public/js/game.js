/**
 * ブリジットの進行（2人。ブリジットの遊び方）
 * - 赤が先手。かわりばんこに、自分の色の点どうしの間に橋を1本架ける。相手の橋とは交われない
 * - 向かい合う2つの自分の辺を、橋でつないだ方の勝ち。引き分けはない
 * - 入れ替え（既定はあり）：最初の1本のあと、後手は打つかわりに色を入れ替えられる。次は元の先手（青になる）が打つ
 */
import BaseGame from './core.js';
import { createRandom } from './random.js';
import { board, winPath, normalizeSize } from './board.js';

export const PLAYER_COUNT = 2;
export const COMMAND_FIELDS = { place: ['at'], swap: [] };
export const COLOR_NAMES = ['赤', '青'];

export default class Game extends BaseGame {
    constructor(players, options = {}) {
        if (players.length !== PLAYER_COUNT) throw new Error('2人で遊びます');
        super(players, options.seed);
        this.options = { seed: this.seed, size: normalizeSize(options.size), swap: options.swap !== false };
        const redSeat = createRandom(this.seed)() < 0.5 ? 0 : 1;
        this.state = {
            redSeat, turn: redSeat, owner: board(this.options.size).points.map(() => null),
            moves: 0, swapped: false, last: null, path: null, result: null
        };
    }

    get current() {
        return this.isOver() ? null : this.state.turn;
    }

    colorOf(seat) {
        return seat === this.state.redSeat ? 0 : 1;
    }

    canSwap(seat) {
        return this.options.swap && !this.state.swapped && this.state.moves === 1 && !this.isOver() && seat === this.state.turn;
    }

    legalActions() {
        if (this.isOver()) return [];
        const list = this.state.owner.flatMap((c, at) => (c === null ? [{ type: 'place', at }] : []));
        if (this.canSwap(this.state.turn)) list.push({ type: 'swap' });
        return list;
    }

    apply(seat, command) {
        const s = this.state;
        if (command.type === 'swap') {
            if (!this.canSwap(seat)) return '入れ替えは、後手の最初の番だけです';
            s.swapped = true;
            s.redSeat = seat;
            s.turn = 1 - seat;
            this.emit({ type: 'swap', seat });
            return { type: 'swap' };
        }
        if (command.type !== 'place' || !Number.isInteger(command.at) || s.owner[command.at] !== null) return 'そこには架けられません';
        const color = this.colorOf(seat);
        s.owner[command.at] = color;
        s.moves++;
        s.last = command.at;
        this.emit({ type: 'place', seat, at: command.at, color });
        const path = winPath(s.owner, color, this.options.size);
        if (path) {
            s.path = path;
            s.result = { winners: [seat] };
            this.emit({ type: 'over', winners: [seat] });
        } else {
            s.turn = 1 - seat;
        }
        return { type: 'place', at: command.at };
    }
}

export function eventText(e, names) {
    if (e.type === 'place') return `${names[e.seat]}（${COLOR_NAMES[e.color]}）が橋を架けた`;
    if (e.type === 'swap') return `${names[e.seat]}が色を入れ替えた`;
    if (e.type === 'over') return `${names[e.winners[0]]}が端から端までつないだ`;
    return '';
}
