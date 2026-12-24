/**
 * 追い風ペダルのルール（DOM に触れない）
 * 1人2台。台ごとに4枚引いて1枚を同時に出し、前から順に進む。後ろにつくと1マス進み、先頭には疲れの札が増える
 */

import RecordedGame from './record.js';
import { shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const TIRED = 'x';
export const TIRED_VALUE = 2;
export const CLIMB_LIMIT = 5;
export const DOWNHILL_MIN = 5;
export const HAND = 4;
export const RIDERS = ['r', 's'];
export const RIDER_NAMES = { r: 'ねばり屋', s: '瞬発屋' };
export const DECKS = { r: [3, 4, 5, 6, 7], s: [2, 3, 4, 5, 9] };
export const START_SQUARES = 4;
const RUNOUT = 8;

// コース：[地形, マス数] の並び。f 平地・u 上り・d 下り。ゴールの線のあとに、走り抜ける分を足す
const course = (name, parts) => {
    const road = parts.map(([kind, n]) => kind.repeat(n)).join('');
    return { name, road: road + 'f'.repeat(RUNOUT), finish: road.length };
};
export const COURSES = {
    plain: course('平原', [['f', 30], ['u', 4], ['d', 4], ['f', 24]]),
    pass: course('峠越え', [['f', 16], ['u', 12], ['d', 8], ['f', 14], ['u', 6], ['f', 6]]),
    hills: course('丘の連なり', [['f', 12], ['u', 4], ['d', 3], ['f', 8], ['u', 5], ['d', 4], ['f', 8], ['u', 4], ['d', 3], ['f', 11]]),
    coast: course('海への下り', [['f', 10], ['u', 8], ['d', 14], ['f', 20], ['u', 3], ['f', 7]]),
    summit: course('山頂ゴール', [['f', 28], ['d', 4], ['f', 14], ['u', 12]])
};
export const SETTINGS = { course: Object.keys(COURSES) };

export const valueOf = (card) => (card === TIRED ? TIRED_VALUE : card);

// その札で走る数（坂の決まりをかける）
export function moveOf(road, pos, card) {
    let move = valueOf(card);
    if (road[pos] === 'd') move = Math.max(move, DOWNHILL_MIN);
    if (road[pos] === 'u') return Math.min(move, CLIMB_LIMIT);
    if (move > CLIMB_LIMIT) {
        const hill = road.slice(pos + 1, pos + move + 1).indexOf('u');
        if (hill >= 0) return Math.max(CLIMB_LIMIT, hill);
    }
    return move;
}

// 前にいる順（先の人ほど前。同じマスはレーン 0 が前）
export const byFront = (a, b) => b.pos - a.pos || a.lane - b.lane;

const freeLane = (riders, pos, self) => {
    const used = riders.filter(r => r !== self && r.pos === pos).map(r => r.lane);
    return [0, 1].find(l => !used.includes(l));
};

// 全員の札を出して走らせる（riders を書き換える）。cards[i] は riders[i] の札
export function resolve(road, riders, cards) {
    const moves = [];
    for (const rider of [...riders].sort(byFront)) {
        const card = cards[riders.indexOf(rider)];
        let target = Math.min(road.length - 1, rider.pos + moveOf(road, rider.pos, card));
        while (target > rider.pos && freeLane(riders, target, rider) === undefined) target--;
        moves.push({ seat: rider.seat, type: rider.type, card, move: target - rider.pos });
        if (target !== rider.pos) {
            rider.lane = freeLane(riders, target, rider);
            rider.pos = target;
        }
    }
    return moves;
}

// 追い風：前の集団との間がちょうど1マスなら、後ろの集団が1マス進む。上り坂では使えない
export function slipstream(road, riders) {
    const flat = (p) => road[p] !== 'u';
    for (let moved = true; moved;) {
        moved = false;
        const taken = new Set(riders.map(r => r.pos));
        for (const start of [...taken].sort((a, b) => a - b)) {
            if (!flat(start)) continue;
            let end = start;
            while (taken.has(end + 1) && flat(end + 1)) end++;
            if (taken.has(end + 1) || !taken.has(end + 2) || !flat(end + 1) || !flat(end + 2)) continue;
            riders.filter(r => r.pos >= start && r.pos <= end).forEach(r => { r.pos++; });
            moved = true;
            break;
        }
    }
}

// すぐ前が空いている自転車（疲れる）
export const exhausted = (riders) => riders.filter(r => !riders.some(o => o.pos === r.pos + 1));

export default class Game extends RecordedGame {
    static COMMAND_FIELDS = { play: ['r', 's'] };

    constructor(players, options = {}) {
        super(players, options, { min: MIN_PLAYERS, max: MAX_PLAYERS });
        this.options.course = Object.hasOwn(COURSES, options.course) ? options.course : SETTINGS.course[0];
        const n = this.players.length;
        const order = shuffle(Array.from({ length: n }, (_, i) => i), this.random);
        // スタートは、順番の早い人から前に並べる（ねばり屋、瞬発屋の順）
        const grid = [...order.map(seat => ({ seat, type: 'r' })), ...order.map(seat => ({ seat, type: 's' }))];
        this.riders = grid.map((g, i) => ({ ...g, pos: START_SQUARES - 1 - Math.floor(i / 2), lane: i % 2 }));
        this.decks = this.players.map(() => Object.fromEntries(RIDERS.map(type => [type, {
            draw: shuffle(DECKS[type].flatMap(v => [v, v, v]), this.random), recycle: []
        }])));
        this.round = 0;
        this.lastRound = null;
        this.deal();
    }

    get course() {
        return COURSES[this.options.course];
    }

    drawHand(deck) {
        const hand = deck.draw.splice(0, HAND);
        if (hand.length < HAND && deck.recycle.length) {
            deck.draw = shuffle(deck.recycle, this.random);
            deck.recycle = [];
            hand.push(...deck.draw.splice(0, HAND - hand.length));
        }
        if (!hand.length) hand.push(TIRED);
        return hand.sort((a, b) => valueOf(a) - valueOf(b));
    }

    deal() {
        this.round++;
        this.hands = this.decks.map(deck => Object.fromEntries(RIDERS.map(type => [type, this.drawHand(deck[type])])));
        this.chosen = this.players.map(() => null);
        this.phase = 'choose';
    }

    actors() {
        return this.phase === 'choose' ? this.players.filter(p => !this.chosen[p.id]).map(p => p.id) : [];
    }

    // 画面で走ったあとを見せる時間（ミリ秒）
    pause() {
        return this.lastRound && this.chosen.every(c => !c) ? 1500 : 0;
    }

    handle(seat, command) {
        if (this.phase !== 'choose') return this.fail('今は出せません');
        if (this.chosen[seat]) return this.fail('もう決めています');
        const ok = RIDERS.every(type => this.hands[seat][type].includes(command[type]));
        if (!ok) return this.fail('2台それぞれ、手札から1枚選びます');
        this.chosen[seat] = { r: command.r, s: command.s };
        if (this.chosen.every(Boolean)) this.run();
        return true;
    }

    run() {
        const { road, finish } = this.course;
        for (const [seat, hands] of this.hands.entries()) {
            for (const type of RIDERS) {
                const rest = [...hands[type]];
                rest.splice(rest.indexOf(this.chosen[seat][type]), 1);
                this.decks[seat][type].recycle.push(...rest);
            }
        }
        const moves = resolve(road, this.riders, this.riders.map(r => this.chosen[r.seat][r.type]));
        const over = this.riders.some(r => r.pos >= finish);
        let tired = [];
        if (!over) {
            slipstream(road, this.riders);
            tired = exhausted(this.riders).map(r => ({ seat: r.seat, type: r.type }));
            tired.forEach(t => this.decks[t.seat][t.type].recycle.push(TIRED));
        }
        this.lastRound = { round: this.round, moves, tired };
        this.log(`${this.round}回目：${moves.map(m => `${this.players[m.seat].name}の${RIDER_NAMES[m.type]} ${valueOf(m.card)}`).join('、')}`);
        // 追い風でゴールの線を越えたときも終わり
        if (this.riders.some(r => r.pos >= finish)) {
            this.phase = 'end';
            const first = [...this.riders].sort(byFront)[0];
            this.winners = [first.seat];
            this.log(`${this.players[first.seat].name}の${RIDER_NAMES[first.type]}が1着です`);
            return;
        }
        this.deal();
    }
}
