/**
 * 見えない合計の進行（2〜8人）
 * - 1人1枚の札は、自分だけ見えない。中央にもう1枚、だれにも見えない札を置く
 * - 番の人は、全部の札の合計より少ないと思う数を、前より大きく宣言するか、前の宣言を「うそだ」と言う
 * - うそだと言われたら全部開く。合計が宣言より小さければ宣言した人、そうでなければ言った人が、命を1つ失う
 * - 命が尽きた人は抜ける。最後の1人の勝ち
 */
import BaseGame from './core.js';
import { createRandom, shuffle } from './random.js';
import { DECK, totalOf, cardName } from './cards.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const LIVES = 3;
export const MAX_BID = 500;
export const COMMAND_FIELDS = { bid: ['value'], doubt: [] };

export default class Game extends BaseGame {
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`${MIN_PLAYERS}〜${MAX_PLAYERS}人で遊びます`);
        super(players, options.seed);
        this.options = { seed: this.seed };
        this.shuffles = 0;
        const n = players.length;
        this.state = {
            lives: Array(n).fill(LIVES),
            hands: Array(n).fill(null),
            center: null,
            deck: this.mixed(DECK),
            discard: [],
            round: 0,
            turn: Math.floor(createRandom(this.seed)() * n),
            bids: [],
            result: null
        };
        this.deal();
    }

    // 混ぜた山（何回目の混ぜ直しかで、並びが決まる）
    mixed(cards) {
        return shuffle([...cards], createRandom((this.seed ^ Math.imul(++this.shuffles, 0x9E3779B1)) >>> 0));
    }

    draw() {
        const s = this.state;
        if (!s.deck.length) {
            s.deck = this.mixed(s.discard);
            s.discard = [];
        }
        return s.deck.pop();
    }

    alive(seat) {
        return this.state.lives[seat] > 0;
    }

    nextSeat(seat) {
        const n = this.players.length;
        for (let i = 1; i <= n; i++) if (this.alive((seat + i) % n)) return (seat + i) % n;
        return seat;
    }

    deal() {
        const s = this.state;
        s.hands = this.players.map(p => (this.alive(p.id) ? this.draw() : null));
        s.center = this.draw();
        s.bids = [];
    }

    get current() {
        return this.isOver() ? null : this.state.turn;
    }

    get bid() {
        return this.state.bids.at(-1) ?? null;
    }

    legalActions() {
        if (this.isOver()) return [];
        return this.bid ? [{ type: 'doubt' }] : [{ type: 'bid', value: 1 }];
    }

    apply(seat, command) {
        const s = this.state;
        if (command.type === 'bid') {
            const value = command.value;
            const min = this.bid ? this.bid.value + 1 : 1;
            if (!Number.isInteger(value) || value < min || value > MAX_BID) return `${min}以上の数を宣言します`;
            s.bids.push({ seat, value });
            this.emit({ type: 'bid', seat, value });
            s.turn = this.nextSeat(seat);
            return { type: 'bid', value };
        }
        if (command.type !== 'doubt') return '操作が正しくありません';
        if (!this.bid) return '最初の人は、数を宣言します';
        this.resolve(seat);
        return { type: 'doubt' };
    }

    resolve(doubter) {
        const s = this.state;
        const { seat: bidder, value } = this.bid;
        const inPlay = [...s.hands.filter(c => c !== null), s.center];
        const { total, drawn } = totalOf(inPlay, () => this.draw());
        const loser = total < value ? bidder : doubter;
        s.lives[loser]--;
        this.emit({ type: 'reveal', round: s.round, hands: [...s.hands], center: s.center, drawn, total, value, bidder, doubter, loser, out: s.lives[loser] === 0 });
        s.discard.push(...inPlay, ...drawn);
        if ([...inPlay, ...drawn].includes('s0')) {
            s.deck = this.mixed([...s.deck, ...s.discard]);
            s.discard = [];
        }
        const left = this.players.filter(p => this.alive(p.id));
        if (left.length === 1) {
            s.result = { winners: [left[0].id] };
            s.hands = s.hands.map(() => null);
            this.emit({ type: 'over', winners: [left[0].id] });
            return;
        }
        s.round++;
        s.turn = this.alive(loser) ? loser : this.nextSeat(loser);
        this.deal();
    }
}

export function eventText(e, names) {
    if (e.type === 'bid') return `${names[e.seat]}の宣言：${e.value}`;
    if (e.type === 'reveal') return `${names[e.doubter]}が「うそだ」。合計${e.total}（宣言${e.value}）。${names[e.loser]}が命を失う${e.out ? '（脱落）' : ''}`;
    return '';
}

export { cardName };
