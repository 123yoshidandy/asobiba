/**
 * ぴたり海賊団のルール（DOM に触れない）
 * 1〜10回戦。回戦と同じ枚数を配り、全員が勝つ回数を宣言してから、1枚ずつ出して勝ちを取り合う
 */

import RecordedGame from './record.js';
import { shuffle } from './random.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 6;
export const ROUNDS = 10;
export const SETTINGS = {};
export const SUITS = { g: 'オウム', y: '宝箱', p: '海図', k: '黒旗' };
export const TRUMP = 'k';

const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
export const DECK = [
    ...Object.keys(SUITS).flatMap(s => range(14).map(n => `${s}${n}`)),
    ...range(5).map(n => `E${n}`),   // 白旗（逃げる札）
    ...range(5).map(n => `P${n}`),   // 海賊
    'M1', 'M2',                      // 人魚
    'K',                             // 大頭領
    'T'                              // 二枚舌（海賊か白旗を選ぶ）
];

export const isNumber = (card) => Object.hasOwn(SUITS, card[0]);
export const suitOf = (card) => (isNumber(card) ? card[0] : null);
export const numberOf = (card) => Number(card.slice(1));

// 出された札の働き：escape・pirate・mermaid・king・number
export function kindOf({ card, as }) {
    if (card === 'T') return as === 'pirate' ? 'pirate' : 'escape';
    if (card === 'K') return 'king';
    return { E: 'escape', P: 'pirate', M: 'mermaid' }[card[0]] ?? 'number';
}

export function cardName(card, as) {
    if (isNumber(card)) return `${SUITS[card[0]]}の${numberOf(card)}`;
    if (card === 'T') return as ? `二枚舌（${as === 'pirate' ? '海賊' : '白旗'}）` : '二枚舌';
    if (card === 'K') return '大頭領';
    return { E: '白旗', P: '海賊', M: '人魚' }[card[0]];
}

// 場の色：逃げる札を除いた最初の札が数の札なら、その色。先に人物の札が出たら、色はない
export function leadSuit(plays) {
    const first = plays.find(p => kindOf(p) !== 'escape');
    return first && isNumber(first.card) ? suitOf(first.card) : null;
}

export function legalCards(hand, plays) {
    const suit = leadSuit(plays);
    if (!suit || !hand.some(c => suitOf(c) === suit)) return [...hand];
    return hand.filter(c => !isNumber(c) || suitOf(c) === suit);
}

// 場を取る札の位置
export function winnerIndex(plays) {
    const kinds = plays.map(kindOf);
    const king = kinds.indexOf('king');
    const mermaid = kinds.indexOf('mermaid');
    const pirate = kinds.indexOf('pirate');
    if (king >= 0) return mermaid >= 0 ? mermaid : king;
    if (pirate >= 0) return pirate;
    if (mermaid >= 0) return mermaid;
    const trumps = plays.some((p, i) => kinds[i] === 'number' && suitOf(p.card) === TRUMP);
    const suit = trumps ? TRUMP : leadSuit(plays);
    let best = -1;
    plays.forEach((p, i) => {
        if (kinds[i] === 'number' && suitOf(p.card) === suit && (best < 0 || numberOf(p.card) > numberOf(plays[best].card))) best = i;
    });
    return Math.max(best, 0); // 全員が逃げたら、最初に出した人
}

// 場を取った人の足し点（宣言が当たったときだけ付く）
export function bonusOf(plays) {
    const winner = kindOf(plays[winnerIndex(plays)]);
    const kinds = plays.map(kindOf);
    let bonus = 0;
    for (const p of plays) {
        if (isNumber(p.card) && numberOf(p.card) === 14) bonus += suitOf(p.card) === TRUMP ? 20 : 10;
    }
    if (winner === 'pirate') bonus += 20 * kinds.filter(k => k === 'mermaid').length;
    if (winner === 'king') bonus += 30 * kinds.filter(k => k === 'pirate').length;
    if (winner === 'mermaid' && kinds.includes('king')) bonus += 40;
    return bonus;
}

export function roundPoints(bid, won, round, bonus) {
    if (bid !== won) return bid === 0 ? -10 * round : -10 * Math.abs(bid - won);
    return (bid === 0 ? 10 * round : 20 * bid) + bonus;
}

export default class Game extends RecordedGame {
    static COMMAND_FIELDS = { bid: ['value'], play: ['card', 'as'] };

    constructor(players, options = {}) {
        super(players, options, { min: MIN_PLAYERS, max: MAX_PLAYERS });
        const n = this.players.length;
        this.scores = Array(n).fill(0);
        this.history = [];
        this.start = Math.floor(this.random() * n);
        this.round = 0;
        this.lastTrick = null;
        this.deal();
    }

    deal() {
        const n = this.players.length;
        this.round++;
        const deck = shuffle([...DECK], this.random);
        this.hands = this.players.map((_, i) => sortHand(deck.slice(i * this.round, (i + 1) * this.round)));
        this.bids = Array(n).fill(null);
        this.won = Array(n).fill(0);
        this.bonus = Array(n).fill(0);
        this.played = [];
        this.trick = [];
        this.leader = (this.start + this.round - 1) % n;
        this.turn = null;
        this.phase = 'bid';
        this.log(`${this.round}回戦。${this.round}枚ずつ配りました`);
    }

    actors() {
        if (this.phase === 'bid') return this.players.filter(p => this.bids[p.id] === null).map(p => p.id);
        return this.phase === 'play' ? [this.turn] : [];
    }

    // 画面で場と結果を見せる時間（ミリ秒）
    pause() {
        if (this.trick.length || !this.lastTrick) return 0;
        return this.phase === 'bid' ? 1500 : 1000;
    }

    legal(seat) {
        return this.phase === 'play' && this.turn === seat ? legalCards(this.hands[seat], this.trick) : [];
    }

    handle(seat, command) {
        return command.type === 'bid' ? this.bid(seat, command.value) : this.play(seat, command);
    }

    bid(seat, value) {
        if (this.phase !== 'bid') return this.fail('今は宣言できません');
        if (this.bids[seat] !== null) return this.fail('もう宣言しています');
        if (!Number.isInteger(value) || value < 0 || value > this.round) return this.fail(`0〜${this.round}で宣言します`);
        this.bids[seat] = value;
        if (this.bids.every(b => b !== null)) {
            this.log(`宣言：${this.players.map(p => `${p.name} ${this.bids[p.id]}`).join('、')}`);
            this.phase = 'play';
            this.turn = this.leader;
            this.lastTrick = null;
        }
        return true;
    }

    play(seat, { card, as }) {
        if (this.phase !== 'play' || this.turn !== seat) return this.fail('あなたの番ではありません');
        if (!this.hands[seat].includes(card)) return this.fail('その札は持っていません');
        if (!this.legal(seat).includes(card)) return this.fail('同じ色を持っているので、その色を出します');
        if (card === 'T' && as !== 'pirate' && as !== 'escape') return this.fail('海賊か白旗を選びます');
        if (card !== 'T' && as !== undefined) return this.fail('その札は選べません');
        this.hands[seat] = this.hands[seat].filter(c => c !== card);
        this.played.push(card);
        this.trick.push(card === 'T' ? { seat, card, as } : { seat, card });
        this.log(`${this.players[seat].name}：${cardName(card, as)}`);
        if (this.trick.length < this.players.length) this.turn = (seat + 1) % this.players.length;
        else this.endTrick();
        return true;
    }

    endTrick() {
        const winner = this.trick[winnerIndex(this.trick)].seat;
        const bonus = bonusOf(this.trick);
        this.won[winner]++;
        this.bonus[winner] += bonus;
        this.lastTrick = { plays: this.trick, winner, bonus };
        this.trick = [];
        this.turn = winner;
        this.log(`${this.players[winner].name}が取りました${bonus ? `（足し点 ${bonus}）` : ''}`);
        if (this.hands[winner].length === 0) this.endRound();
    }

    endRound() {
        const points = this.players.map(p => roundPoints(this.bids[p.id], this.won[p.id], this.round, this.bonus[p.id]));
        points.forEach((v, i) => { this.scores[i] += v; });
        this.history.push({ round: this.round, bids: [...this.bids], won: [...this.won], points });
        this.log(`${this.round}回戦の点：${this.players.map(p => `${p.name} ${points[p.id]}`).join('、')}`);
        if (this.round < ROUNDS) {
            this.deal();
            return;
        }
        this.phase = 'end';
        this.turn = null;
        const top = Math.max(...this.scores);
        this.winners = this.players.filter(p => this.scores[p.id] === top).map(p => p.id);
    }
}

const SORT = 'kgypKPMTE';
export const sortHand = (hand) => hand.sort((a, b) => SORT.indexOf(a[0]) - SORT.indexOf(b[0]) || (numberOf(a) || 0) - (numberOf(b) || 0));
