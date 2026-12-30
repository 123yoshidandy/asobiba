/**
 * ぐるり街道レースのルール（DOM に触れない）
 * 番のはじめに1枚引き、1枚を使うか捨てる。距離の札で目標の距離ちょうどまで走った人の勝ち
 */

import RecordedGame from './record.js';
import { shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 6;
export const SETTINGS = { target: ['700', '1000'] };

// name：名前、count：枚数。km は距離の札、against は相手に出す札、fix は直す札が直すもの、guards は守る札が防ぐもの
export const CARDS = {
    d25: { name: '25km', count: 10, km: 25 },
    d50: { name: '50km', count: 10, km: 50 },
    d75: { name: '75km', count: 10, km: 75 },
    d100: { name: '100km', count: 12, km: 100 },
    d200: { name: '200km', count: 4, km: 200 },
    hStop: { name: '赤信号', count: 5, attack: true },
    hCrash: { name: '事故', count: 3, attack: true },
    hGas: { name: 'ガス欠', count: 3, attack: true },
    hTire: { name: 'パンク', count: 3, attack: true },
    hLimit: { name: '速度制限', count: 4, attack: true },
    rGo: { name: '青信号', count: 14, fix: 'hStop' },
    rRepair: { name: '修理', count: 6, fix: 'hCrash' },
    rFuel: { name: '給油', count: 6, fix: 'hGas' },
    rSpare: { name: '予備タイヤ', count: 6, fix: 'hTire' },
    rEnd: { name: '制限解除', count: 6, fix: 'hLimit' },
    sDriver: { name: '名ドライバー', count: 1, guards: ['hCrash'] },
    sTank: { name: '大型タンク', count: 1, guards: ['hGas'] },
    sTire: { name: '頑丈タイヤ', count: 1, guards: ['hTire'] },
    sSiren: { name: '緊急車両', count: 1, guards: ['hStop', 'hLimit'] }
};
export const DECK = Object.entries(CARDS).flatMap(([id, c]) => Array(c.count).fill(id));
export const safetyFor = (hazard) => Object.keys(CARDS).find(id => CARDS[id].guards?.includes(hazard));

export const hasSiren = (car) => car.safeties.includes('sSiren');
export const canDrive = (car) => !car.battle && (car.green || hasSiren(car));
export const guarded = (car, hazard) => car.safeties.includes(safetyFor(hazard));

// card を car に（相手に出す札は target の車に）使えるか
export function canAttack(card, target) {
    if (guarded(target, card)) return false;
    return card === 'hLimit' ? !target.limited : canDrive(target);
}

export function canUse(card, car, goal) {
    const c = CARDS[card];
    if (c.km) return canDrive(car) && car.km + c.km <= goal && (!car.limited || c.km <= 50) && (c.km < 200 || car.long < 2);
    if (c.fix === 'hStop') return car.battle === 'hStop' || (!car.battle && !car.green && !hasSiren(car));
    if (c.fix === 'hLimit') return car.limited;
    if (c.fix) return car.battle === c.fix;
    return !!c.guards;
}

export default class Game extends RecordedGame {
    static COMMAND_FIELDS = { play: ['index', 'target'], discard: ['index'] };

    constructor(players, options = {}) {
        super(players, options, { min: MIN_PLAYERS, max: MAX_PLAYERS });
        this.options.target = SETTINGS.target.includes(options.target) ? options.target : SETTINGS.target[0];
        this.goal = Number(this.options.target);
        this.deck = shuffle([...DECK], this.random);
        this.cars = this.players.map(() => ({ km: 0, long: 0, green: false, battle: null, limited: false, safeties: [] }));
        this.hands = this.players.map(() => this.deck.splice(0, HAND_SIZE));
        this.phase = 'play';
        this.turn = null;
        this.last = null;
        this.pile = [];          // 使い終わった札と捨て札
        this.reshuffled = false;
        // 席ごとの [ほかの車に攻撃できる状況で番を終えた回数, そのうち攻撃した回数]（CPU の読みが使う。車の状態だけで決まる。ビューと保存には入れず、記録の再現で作り直す）
        this.attacks = this.players.map(() => [0, 0]);
        this.log(`${this.goal}kmのレースが始まりました`);
        this.startTurn(Math.floor(this.random() * this.players.length));
    }

    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    startTurn(seat) {
        const n = this.players.length;
        for (let i = 0; i < n; i++) {
            const next = (seat + i) % n;
            this.draw(next);
            if (this.hands[next].length) {
                this.turn = next;
                return;
            }
        }
        this.finish();
    }

    // 1枚引く。山札が切れたら、1回だけ捨て札を切り直す
    draw(seat) {
        if (!this.deck.length && !this.reshuffled && this.pile.length) {
            this.reshuffled = true;
            this.deck = shuffle(this.pile.splice(0), this.random);
            this.log('捨て札を切り直して、山札にしました');
        }
        if (this.deck.length) this.hands[seat].push(this.deck.pop());
    }

    finish() {
        const best = Math.max(...this.cars.map(c => c.km));
        this.winners = this.players.filter(p => this.cars[p.id].km === best).map(p => p.id);
        this.phase = 'end';
        this.turn = null;
        this.log(`終わりです。${this.winners.map(i => this.players[i].name).join('・')}の勝ち（${best}km）`);
    }

    // seat の手札 index の札を、使える相手の席（自分に使う札は自分の席）
    targetsOf(seat, index) {
        const card = this.hands[seat][index];
        if (!card) return [];
        if (CARDS[card].attack) return this.players.map(p => p.id).filter(id => id !== seat && canAttack(card, this.cars[id]));
        return canUse(card, this.cars[seat], this.goal) ? [seat] : [];
    }

    handle(seat, { type, index, target }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const card = this.hands[seat][index];
        if (!Number.isInteger(index) || !card) return this.fail('その札は持っていません');
        const name = this.players[seat].name;
        const open = this.cars.some((car, p) => p !== seat && Object.keys(CARDS).some(id => CARDS[id].attack && canAttack(id, car)));
        if (type === 'discard') {
            if (open) this.attacks[seat][0]++;
            this.hands[seat].splice(index, 1);
            this.pile.push(card);
            this.last = { kind: 'discard', seat, card };
            this.log(`${name}が${CARDS[card].name}を捨てました`);
            this.startTurn((seat + 1) % this.players.length);
            return true;
        }
        const targets = this.targetsOf(seat, index);
        if (!targets.length) return this.fail('今はその札を使えません');
        const to = CARDS[card].attack ? target : seat;
        if (!targets.includes(to)) return this.fail('その相手には使えません');
        this.hands[seat].splice(index, 1);
        // 守る札は番が続くので数えない
        if (open && !CARDS[card].guards) {
            this.attacks[seat][0]++;
            if (CARDS[card].attack) this.attacks[seat][1]++;
        }
        this.apply(seat, card, to);
        return true;
    }

    apply(seat, card, to) {
        const c = CARDS[card];
        const car = this.cars[to];
        const name = this.players[seat].name;
        const next = (seat + 1) % this.players.length;
        this.last = { kind: 'play', seat, card, target: to };
        if (c.attack || c.fix) this.pile.push(card);
        if (c.attack) {
            const safety = safetyFor(card);
            const held = this.hands[to].indexOf(safety);
            if (held >= 0) {
                // 守る札を持っていれば、すぐに出して防ぎ、番をもらう
                this.hands[to].splice(held, 1);
                this.cars[to].safeties.push(safety);
                this.last = { kind: 'block', seat, card, target: to, safety };
                this.log(`${name}の${c.name}を、${this.players[to].name}が${CARDS[safety].name}で防ぎました`);
                this.draw(to);
                this.startTurn(to);
                return;
            }
            if (card === 'hLimit') car.limited = true;
            else {
                car.battle = card;
                car.green = false;
            }
            this.log(`${name}が${this.players[to].name}に${c.name}を出しました`);
        } else if (c.km) {
            car.km += c.km;
            if (c.km === 200) car.long++;
            this.log(`${name}が${c.name}進みました（${car.km}km）`);
            if (car.km === this.goal) {
                this.winners = [seat];
                this.phase = 'end';
                this.turn = null;
                this.log(`${name}がゴールしました`);
                return;
            }
        } else if (c.fix) {
            if (card === 'rEnd') car.limited = false;
            else if (card === 'rGo') {
                car.battle = null;
                car.green = true;
            } else car.battle = null;
            this.log(`${name}が${c.name}を使いました`);
        } else {
            car.safeties.push(card);
            if (c.guards.includes(car.battle)) car.battle = null;
            if (card === 'sSiren') car.limited = false;
            this.log(`${name}が${c.name}を出しました（もう一度）`);
            this.startTurn(seat);
            return;
        }
        this.startTurn(next);
    }
}
