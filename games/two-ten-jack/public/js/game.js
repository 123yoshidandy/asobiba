/**
 * ツーテンジャックのルール（DOM に触れない）
 * 2人で6枚ずつ持ち、1枚ずつ出して取り合う。取った札の2・10・Jなどが点になる（プラスもマイナスもある）
 */

import RecordedGame from './record.js';
import { shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
export const HAND_SIZE = 6;
// 目標の点（'1' は1局だけの勝負）。先頭が既定
export const SETTINGS = { target: ['16', '31', '1'] };
export const SUITS = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const SUIT_NAMES = { S: 'スペード', H: 'ハート', D: 'ダイヤ', C: 'クラブ' };
export const TRUMP = 'H';
export const SPEC = 'S14';

export const DECK = Object.keys(SUITS).flatMap(s => Array.from({ length: 13 }, (_, i) => `${s}${i + 2}`));

export const rankOf = (card) => Number(card.slice(1));
export const rankName = (card) => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }[rankOf(card)] ?? String(rankOf(card)));
export const cardName = (card) => `${SUIT_NAMES[card[0]]}の${rankName(card)}`;

export function pointsOf(card) {
    const rank = rankOf(card);
    if (card === SPEC) return 1;
    if (card === 'D6') return 1;
    if (rank !== 2 && rank !== 10 && rank !== 11) return 0;
    return { H: 5, C: -5, S: 1, D: 0 }[card[0]];
}
export const sumPoints = (cards) => cards.reduce((sum, c) => sum + pointsOf(c), 0);

// その札が従える（従ったことになる）マーク。スペードのAはスペードでもハートでもある
export const followsSuit = (card, suit) => card[0] === suit || (card === SPEC && suit === TRUMP);
const isTrump = (card) => card[0] === TRUMP || card === SPEC;

// 場の最初の札のマーク。スペードのAは出した人が決めた方
export const leadSuit = (trick) => (trick.length ? (trick[0].card === SPEC ? trick[0].suit : trick[0].card[0]) : null);

export function legalCards(hand, trick) {
    const suit = leadSuit(trick);
    if (!suit) return [...hand];
    const follow = hand.filter(c => followsSuit(c, suit));
    if (follow.length) return follow;
    const trumps = hand.filter(isTrump);
    return trumps.length ? trumps : [...hand];
}

// 場を取る札の位置
export function winnerIndex(trick) {
    const spec = trick.findIndex(p => p.card === SPEC);
    if (spec >= 0) return spec;
    const suit = trick.some(p => p.card[0] === TRUMP) ? TRUMP : leadSuit(trick);
    let best = 0;
    trick.forEach((p, i) => {
        if (p.card[0] !== suit) return;
        if (trick[best].card[0] !== suit || rankOf(p.card) > rankOf(trick[best].card)) best = i;
    });
    return best;
}

const SORT = 'SHCD';
export const sortHand = (hand) => hand.sort((a, b) => SORT.indexOf(a[0]) - SORT.indexOf(b[0]) || rankOf(a) - rankOf(b));

export default class Game extends RecordedGame {
    static COMMAND_FIELDS = { play: ['card', 'suit'] };

    constructor(players, options = {}) {
        super(players, options, { min: MIN_PLAYERS, max: MAX_PLAYERS });
        this.options.target = SETTINGS.target.includes(options.target) ? options.target : SETTINGS.target[0];
        this.scores = [0, 0];
        this.history = [];
        this.dealer = Math.floor(this.random() * 2);
        this.deal_ = 0;
        this.lastTrick = null;
        this.deal();
    }

    deal() {
        this.deal_++;
        const deck = shuffle([...DECK], this.random);
        this.hands = [0, 1].map(i => sortHand(deck.slice(i * HAND_SIZE, (i + 1) * HAND_SIZE)));
        this.stock = deck.slice(2 * HAND_SIZE);
        this.taken = [[], []];
        this.played = [];
        this.trick = [];
        this.turn = 1 - this.dealer;
        this.phase = 'play';
        this.log(`${this.deal_}局目。6枚ずつ配りました`);
    }

    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    // 画面で場を見せる時間（ミリ秒）
    pause() {
        return !this.trick.length && this.lastTrick ? 1100 : 0;
    }

    legal(seat) {
        return this.phase === 'play' && this.turn === seat ? legalCards(this.hands[seat], this.trick) : [];
    }

    handle(seat, { card, suit }) {
        if (this.phase !== 'play' || this.turn !== seat) return this.fail('あなたの番ではありません');
        if (!this.hands[seat].includes(card)) return this.fail('その札は持っていません');
        if (!this.legal(seat).includes(card)) return this.fail('同じマーク（なければ切り札）を出します');
        const leading = this.trick.length === 0;
        if (card === SPEC && leading) {
            if (suit !== 'S' && suit !== TRUMP) return this.fail('スペードかハートを選びます');
        } else if (suit !== undefined) return this.fail('その札は選べません');
        this.hands[seat] = this.hands[seat].filter(c => c !== card);
        this.played.push(card);
        this.trick.push(suit ? { seat, card, suit } : { seat, card });
        this.log(`${this.players[seat].name}：${cardName(card)}${suit ? `（${SUIT_NAMES[suit]}として）` : ''}`);
        if (this.trick.length < 2) this.turn = 1 - seat;
        else this.endTrick();
        return true;
    }

    endTrick() {
        const winner = this.trick[winnerIndex(this.trick)].seat;
        const cards = this.trick.map(p => p.card);
        this.taken[winner].push(...cards);
        const points = sumPoints(cards);
        this.lastTrick = { plays: this.trick, winner, points };
        this.trick = [];
        this.turn = winner;
        this.log(`${this.players[winner].name}が取りました${points ? `（${points > 0 ? '+' : ''}${points}点）` : ''}`);
        if (this.stock.length) {
            for (const seat of [winner, 1 - winner]) {
                this.hands[seat].push(this.stock.shift());
                sortHand(this.hands[seat]);
            }
        }
        if (!this.hands[0].length && !this.hands[1].length) this.endDeal();
    }

    endDeal() {
        const points = this.taken.map(sumPoints);
        points.forEach((v, i) => { this.scores[i] += v; });
        this.history.push({ deal: this.deal_, points });
        this.log(`${this.deal_}局目の点：${this.players.map(p => `${p.name} ${points[p.id]}`).join('、')}`);
        const target = this.options.target === '1' ? -Infinity : Number(this.options.target);
        const [a, b] = this.scores;
        if (this.options.target !== '1' && (Math.max(a, b) < target || a === b)) {
            this.dealer = 1 - this.dealer;
            this.deal();
            return;
        }
        this.phase = 'end';
        this.turn = null;
        this.winners = a === b ? [0, 1] : [a > b ? 0 : 1];
    }
}
