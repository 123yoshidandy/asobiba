/**
 * つよいの読み：見えない札（ほかの人の手札と山札）を何度も配り直し、手ごとにレースの終わりまで打って比べる。
 * ほかの人の本当の手札と山札の並びは使わない。回数で打ち切る。
 * 速くするため、札は番号にして、ルールは必要な分だけをここで持つ
 */

import { CARDS } from './game.js';

const IDS = Object.keys(CARDS);
const NO = Object.fromEntries(IDS.map((id, i) => [id, i]));
const KM = IDS.map(id => CARDS[id].km ?? 0);
const ATTACK = IDS.map(id => !!CARDS[id].attack);
const FIX = IDS.map(id => (CARDS[id].fix ? NO[CARDS[id].fix] : -1));
const GUARDS = IDS.map(id => (CARDS[id].guards ?? []).reduce((mask, h) => mask | (1 << NO[h]), 0));
const STOP = NO.hStop;
const LIMIT = NO.hLimit;
const SIREN = NO.sSiren;
const SAFETY = IDS.map((_, h) => GUARDS.findIndex(mask => mask & (1 << h)));

const guarded = (car, hazard) => (car.guard & (1 << hazard)) !== 0;
const canDrive = (car) => car.battle < 0 && (car.green || car.siren);
const canAttack = (card, car) => !guarded(car, card) && (card === LIMIT ? !car.limited : canDrive(car));

function canUse(card, car, goal) {
    const km = KM[card];
    if (km) return canDrive(car) && car.km + km <= goal && (!car.limited || km <= 50) && (km < 200 || car.long < 2);
    const fix = FIX[card];
    if (fix === STOP) return car.battle === STOP || (car.battle < 0 && !car.green && !car.siren);
    if (fix === LIMIT) return car.limited;
    if (fix >= 0) return car.battle === fix;
    return true;
}

// 手元に残しておきたい度合い。小さいものから捨てる
function keepValue(s, seat, index) {
    const hand = s.hands[seat];
    const card = hand[index];
    const car = s.cars[seat];
    if (GUARDS[card]) return 100;
    let same = 0;
    for (let i = 0; i < index; i++) if (hand[i] === card) same++;
    const km = KM[card];
    if (km) {
        const rest = s.goal - car.km;
        if (km > rest || (km === 200 && car.long >= 2)) return 0;
        return 30 + km / 10 - same * 8 + (km === rest ? 20 : 0);
    }
    const fix = FIX[card];
    if (fix >= 0) {
        if (guarded(car, fix)) return 1;
        return (fix === STOP ? 55 : fix === LIMIT ? 15 : 35) + (car.battle === fix ? 40 : 0) - same * 25;
    }
    for (let p = 0; p < s.cars.length; p++) if (p !== seat && !guarded(s.cars[p], card)) return (card === LIMIT ? 20 : 32) - same * 6;
    return 2;
}

// 攻撃しない相手の見立て。見る前の重みと、ふだんの相手・攻撃しない相手が、攻撃できる状況で攻撃する割合
const PASSIVE_PRIOR = 0.1;
const USUAL_RATE = 0.35;
const PASSIVE_RATE = 0.02;

// その席の [攻撃できた番の数, 攻撃した数] から、攻撃しない相手らしさを出す
export function passiveChance([turns, attacks] = [0, 0]) {
    const like = (rate) => rate ** attacks * (1 - rate) ** (turns - attacks);
    const passive = PASSIVE_PRIOR * like(PASSIVE_RATE);
    return passive / (passive + (1 - PASSIVE_PRIOR) * like(USUAL_RATE));
}

// 読みの中の打ち方。[手札の位置, 相手（使うとき。捨てるときは -1）]
function policy(s, random, options) {
    const seat = s.turn;
    const hand = s.hands[seat];
    const car = s.cars[seat];
    const n = s.cars.length;
    const rest = s.goal - car.km;
    let best = 0;
    let index = -1;
    let target = -1;
    const offer = (value, i, t) => {
        const v = value + random() * options.noise;
        if (v > best) { best = v; index = i; target = t; }
    };
    for (let i = 0; i < hand.length; i++) {
        const card = hand[i];
        const km = KM[card];
        if (ATTACK[card]) {
            for (let p = 0; p < n && !s.passive[seat]; p++) {
                const other = s.cars[p];
                if (p === seat || !canAttack(card, other)) continue;
                const value = (card === LIMIT ? 400 : options.attack) + (other.km - car.km) / 5 + (other.km + (canDrive(other) ? 60 : 0)) / 10
                    + (s.goal - other.km <= 250 ? 150 : 0);
                offer(value, i, p);
            }
        } else if (!canUse(card, car, s.goal)) continue;
        else if (km) {
            if (km === rest) return [i, seat];
            offer(500 + km + (rest - km >= 100 || hand.some((x, k) => k !== i && KM[x] === rest - km) ? 30 : 0), i, seat);
        } else if (FIX[card] >= 0) offer(FIX[card] === LIMIT ? 450 : 800, i, seat);
        else if ((GUARDS[card] && car.battle >= 0 && (GUARDS[card] & (1 << car.battle))) || (card === SIREN && (car.limited || !canDrive(car)))) offer(900, i, seat);
        else if (s.reshuffled && s.deck.length < n * 3) offer(700, i, seat);
    }
    if (index >= 0) return [index, target];
    let low = Infinity;
    for (let i = 0; i < hand.length; i++) {
        const v = keepValue(s, seat, i) + random() * options.keepNoise;
        if (v < low) { low = v; index = i; }
    }
    return [index, -1];
}

function draw(s, seat) {
    if (!s.deck.length && !s.reshuffled && s.pile.length) {
        s.reshuffled = true;
        s.deck = shuffle(s.pile, s.random);
        s.pile = [];
    }
    if (s.deck.length) s.hands[seat].push(s.deck.pop());
}

function startTurn(s, seat) {
    const n = s.cars.length;
    for (let i = 0; i < n; i++) {
        const next = (seat + i) % n;
        draw(s, next);
        if (s.hands[next].length) {
            s.turn = next;
            return;
        }
    }
    s.over = true;
}

// 手を当てる（target が -1 は捨てる）
function act(s, index, target) {
    const seat = s.turn;
    const card = s.hands[seat].splice(index, 1)[0];
    const next = (seat + 1) % s.cars.length;
    if (target < 0) {
        s.pile.push(card);
        startTurn(s, next);
        return;
    }
    const car = s.cars[target];
    if (ATTACK[card] || FIX[card] >= 0) s.pile.push(card);
    if (ATTACK[card]) {
        const held = s.hands[target].indexOf(SAFETY[card]);
        if (held >= 0) {
            s.hands[target].splice(held, 1);
            protect(car, SAFETY[card]);
            draw(s, target);
            startTurn(s, target);
            return;
        }
        if (card === LIMIT) car.limited = true;
        else { car.battle = card; car.green = false; }
    } else if (KM[card]) {
        car.km += KM[card];
        if (KM[card] === 200) car.long++;
        if (car.km === s.goal) { s.over = true; s.winner = target; return; }
    } else if (FIX[card] >= 0) {
        if (FIX[card] === LIMIT) car.limited = false;
        else { car.battle = -1; if (FIX[card] === STOP) car.green = true; }
    } else {
        protect(car, card);
        startTurn(s, seat);
        return;
    }
    startTurn(s, next);
}

// 守る札を出す
function protect(car, card) {
    car.guard |= GUARDS[card];
    if (car.battle >= 0 && (GUARDS[card] & (1 << car.battle))) car.battle = -1;
    if (card === SIREN) { car.siren = true; car.limited = false; }
}

function shuffle(list, random) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const t = out[i]; out[i] = out[j]; out[j] = t;
    }
    return out;
}

// me の勝ちの取り分に、距離の差を少し足す
function outcome(s, me, options) {
    let best = 0;
    for (let p = 0; p < s.cars.length; p++) if (p !== me) best = Math.max(best, s.cars[p].km);
    const mine = s.cars[me].km;
    let win;
    if (s.winner >= 0) win = s.winner === me ? 1 : 0;
    else {
        const same = 1 + s.cars.filter((c, p) => p !== me && c.km === mine).length;
        win = mine > best ? 1 : mine === best ? 1 / same : 0;
    }
    return win + options.margin * (mine - best);
}

// 見えていない札。走った距離の札は、大きいものから使ったとみなす
function unseenCards(view, pile) {
    const left = IDS.map(id => CARDS[id].count);
    const take = (id) => { if (left[NO[id]] > 0) left[NO[id]]--; };
    view.hand.forEach(take);
    pile.forEach(take);
    for (const car of view.cars) {
        car.safeties.forEach(take);
        let km = car.km;
        for (let k = 0; k < car.long; k++) { take('d200'); km -= 200; }
        for (const id of ['d100', 'd75', 'd50', 'd25']) {
            while (km >= CARDS[id].km && left[NO[id]] > 0) { take(id); km -= CARDS[id].km; }
        }
    }
    return left.flatMap((count, card) => Array(count).fill(card));
}

/**
 * pile：使い終わった札と捨て札（どれも出したときに全員に見えている）。
 * moves（[{ type, index, target }]）のうち、よい手の位置を返す。priors は下の決め方の手に足す点。
 * 回数の first の割合を全部の手に使い、残りは上位 keepers 個だけで打つ
 */
export function choose(view, pile, moves, priors, random, options, attacks = []) {
    const me = view.you;
    const n = view.players.length;
    const hand = view.hand.map(id => NO[id]);
    const unseen = unseenCards(view, pile);
    const cars = view.cars.map(c => ({
        km: c.km, long: c.long, green: c.green, limited: c.limited, battle: c.battle ? NO[c.battle] : -1,
        siren: c.safeties.includes('sSiren'), guard: c.safeties.reduce((mask, id) => mask | GUARDS[NO[id]], 0)
    }));
    const passive = view.players.map((_, seat) => (seat === me ? 0 : passiveChance(attacks[seat])));
    const first = Math.max(2, Math.ceil(options.rollouts * options.first / moves.length));
    const keepers = Math.min(options.keepers, moves.length);
    const worlds = first + Math.floor(options.rollouts * (1 - options.first) / keepers);
    const total = moves.map(() => 0);
    let alive = moves.map((_, i) => i);
    const ranked = (w) => [...alive].sort((a, b) => total[b] + w * priors[b] - total[a] - w * priors[a] || a - b);
    for (let w = 0; w < worlds; w++) {
        if (w === first) alive = ranked(first).slice(0, keepers);
        const pool = shuffle(unseen, random);
        let at = 0;
        const hands = view.players.map((p, seat) => (seat === me ? hand : pool.slice(at, at += p.count)));
        const deck = pool.slice(at, at + view.drawCount);
        const seed = Math.floor(random() * 4294967296) >>> 0;
        // 相手が攻撃するかどうかは、回ごとに見立ての割合で決める（同じ回の手は同じ）
        const calm = passive.map(p => random() < p);
        for (const i of alive) {
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const s = {
                goal: view.goal, turn: me, passive: calm, over: false, winner: -1, reshuffled: view.reshuffled, random: rng,
                hands: hands.map(h => h.slice()), cars: cars.map(c => ({ ...c })), deck: deck.slice(), pile: pile.map(id => NO[id])
            };
            const move = moves[i];
            act(s, move.index, move.type === 'discard' ? -1 : move.target ?? me);
            for (let k = 0; k < 600 && !s.over; k++) {
                const [index, target] = policy(s, rng, options);
                act(s, index, target);
            }
            total[i] += outcome(s, me, options);
        }
    }
    return ranked(worlds)[0];
}
