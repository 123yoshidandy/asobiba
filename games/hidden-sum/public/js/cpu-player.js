/**
 * CPU の宣言（DOM に依存しない）。自分の席のビューだけを見る
 * - やさしい：打てる手からでたらめに選ぶ（上げ幅は小さめ）。ときどき（sensible の割合で）ふつうの手
 * - ふつう：見えていない札（自分と中央）を、残りの札から何度も引いてみて、合計の見込みを数える
 * - つよい：自分の札の候補ごとに「ほかの人からは合計がどう見えるか」を残りの札の全部の組で数え、
 *   宣言から自分の札の見込みを直し、次の人が「うそだ」と言う見込みを入れて、「うそだ」と言うか、直前の1つ上を宣言するかを選ぶ
 */
import { createGameView } from './game-view.js';
import { createRandom, randomInt } from './random.js';
import { DECK, totalOf } from './cards.js';
import { MAX_BID } from './game.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

export const PROFILES = {
    easy: { samples: 0, sensible: 0.15, doubt: 0.3, step: 12 }, // doubt：「うそだ」と言う割合。step：宣言の上げ幅の上限
    normal: { samples: 250, margin: 0.14 },
    // push：ほかの人は、通る見込みがこれ以上の数まで上げてくるとみる
    // over・under：宣言がその数より上・下のときの、ありえなさの幅。floor：どの札でも残す重み
    // doubt・blur：次の人が「うそだ」と言い始める見込みと、そのばらつき
    // margin：自分から「うそだ」と言うのをためらう分。blur は広めにとる（打ち方の違う相手にも崩れないように）
    strong: { samples: 0, exact: true, push: 0.7, over: 2, under: 3, floor: 0.01, doubt: 0.4, blur: 0.35, margin: 0.1 }
};

export function cpuSeat(game) {
    if (game.isOver()) return null;
    return game.players[game.current].isCPU ? game.current : null;
}
export const isCpuTurn = (game) => cpuSeat(game) !== null;

function cpuRandom(game, seat) {
    let h = Math.imul((game.seed ^ 0x9E3779B9) >>> 0 ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// 残りの札：全部から、見えている札と使った札を除く
export function unseen(view) {
    const pool = DECK.map(String);
    const remove = (card) => {
        const i = pool.indexOf(String(card));
        if (i >= 0) pool.splice(i, 1);
    };
    view.used.forEach(remove);
    for (const p of view.players) if (p.card !== null) remove(p.card);
    const back = (c) => (c === 's0' || c === '?' || c === 'max' || c === 'x2' ? c : Number(c));
    return (pool.length >= 3 ? pool : DECK).map(back);
}

// 合計の見込み：引いてみた合計の一覧（ふつう）
export function estimate(view, seat, profile, random) {
    const pool = unseen(view);
    const others = view.players.filter(p => p.card !== null);
    const samples = [];
    for (let k = 0; k < profile.samples; k++) {
        const rest = pool.slice();
        const take = () => (rest.length ? rest.splice(randomInt(random, rest.length), 1)[0] : null);
        const mine = take();
        const center = take();
        samples.push(totalOf([mine, center, ...others.map(p => p.card)], take).total);
    }
    return samples;
}

const chance = (samples, value) => samples.filter(total => total >= value).length / samples.length;

// ---- つよい：残りの札を全部の組で数える ----

const LOW = 60;
const SIZE = 500;
// 合計は totalOf と同じ数え方（？は、引き直す札をならして3とみる）。全部の組を数えるので、共通の札をまとめてから2枚ずつ足す
const BASE = { sum: 0, max: -Infinity, zero: false, twice: false };
function add(to, from, card) {
    let { sum, max, zero, twice } = from;
    if (card === 'max') zero = true;
    else if (card === 'x2') twice = true;
    else {
        const value = card === '?' ? 3 : card === 's0' ? 0 : card;
        if (typeof value === 'number') {
            sum += value;
            if (value > max) max = value;
        }
    }
    to.sum = sum;
    to.max = max;
    to.zero = zero;
    to.twice = twice;
    return to;
}
const summarize = (cards) => cards.reduce((all, card) => add(all, all, card), { ...BASE });
const finish = ({ sum, max, zero, twice }) => (zero && max > -Infinity ? sum - max : sum) * (twice ? 2 : 1);

// 合計の一覧から、「合計が v 以上になる割合」を引けるようにする
function survival(totals) {
    const share = new Float64Array(SIZE);
    for (const t of totals) share[Math.max(0, Math.min(SIZE - 1, t + LOW))] += 1 / totals.length;
    for (let i = SIZE - 2; i >= 0; i--) share[i] += share[i + 1];
    return (value) => share[Math.max(0, Math.min(SIZE - 1, value + LOW))];
}

// 自分の札の候補ごとの { weight（ありそうな度合い）, mine（本当の合計）, next（次の人から見た合計）, push（次の人が上げてくる数） }
function hypotheses(view, seat, profile, next) {
    const pool = unseen(view);
    const others = view.players.filter(p => p.card !== null);
    const pairs = [];
    for (let a = 0; a < pool.length; a++) for (let b = a + 1; b < pool.length; b++) pairs.push([pool[a], pool[b]]);
    const list = [];
    const one = { ...BASE };
    const two = { ...BASE };
    // 共通の札のまとめが同じなら分布も同じなので、この1手の中では使い回す
    const spreads = new Map();
    const spread = (shown) => {
        const key = `${shown.sum},${shown.max},${shown.zero},${shown.twice}`;
        if (!spreads.has(key)) spreads.set(key, survival(pairs.map(([x, y]) => finish(add(two, add(one, shown, x), y)))));
        return spreads.get(key);
    };
    for (const card of new Set(pool)) {
        const seen = new Map();
        // p の人は、自分の札と中央の札が見えない
        const belief = (p) => {
            if (!seen.has(p)) {
                const shown = summarize([...others.filter(o => o.id !== p).map(o => o.card), card]);
                seen.set(p, spread(shown));
            }
            return seen.get(p);
        };
        const reach = (atLeast) => {
            let value = 1;
            while (atLeast(value + 1) >= profile.push) value++;
            return value;
        };
        let weight = pool.filter(c => c === card).length;
        let last = 0;
        for (const bid of view.bids) {
            if (bid.seat !== seat) {
                const gap = bid.value - Math.max(reach(belief(bid.seat)), last + 1);
                // 直前の1つ上は、仕方なく上げただけかもしれないので、低くても札の手がかりにしない
                if (gap > 0 || bid.value > last + 1) weight *= profile.floor + Math.exp(-(gap * gap) / (2 * (gap > 0 ? profile.over : profile.under) ** 2));
            }
            last = bid.value;
        }
        const rest = pool.slice();
        rest.splice(rest.indexOf(card), 1);
        const shown = summarize([...others.map(o => o.card), card]);
        list.push({ weight, mine: survival(rest.map(c => finish(add(one, shown, c)))), next: belief(next), push: reach(belief(next)) });
    }
    return list;
}

function aim(view, seat, profile) {
    const last = view.bids.at(-1)?.value ?? 0;
    const n = view.players.length;
    let next = seat;
    for (let i = 1; i < n; i++) {
        if (view.players[(seat + i) % n].lives > 0) {
            next = (seat + i) % n;
            break;
        }
    }
    const list = hypotheses(view, seat, profile, next);
    const all = list.reduce((a, h) => a + h.weight, 0);
    const mean = (f) => list.reduce((a, h) => a + h.weight * f(h), 0) / all;
    // 宣言は、直前の1つ上。命を失わない見込みは、「うそだ」と言われて当たっているか、次の人が上げた数に合計が届かないか
    const value = last + 1;
    const score = mean((h) => {
        const doubted = 1 / (1 + Math.exp((h.next(value) - profile.doubt) / profile.blur));
        return doubted * h.mine(value) + (1 - doubted) * (1 - h.mine(Math.max(value + 1, h.push)));
    });
    if (last && 1 - mean(h => h.mine(last)) > score + profile.margin) return { type: 'doubt' };
    return { type: 'bid', value };
}

export function decide(view, seat, profile, random) {
    if (profile.exact) return aim(view, seat, profile);
    const last = view.bids.at(-1)?.value ?? 0;
    const next = Math.max(1, last + 1);
    if (!profile.samples) {
        if (random() < profile.sensible) return decide(view, seat, PROFILES.normal, random);
        if (last && (random() < profile.doubt || next > MAX_BID)) return { type: 'doubt' };
        return { type: 'bid', value: Math.min(MAX_BID, next + randomInt(random, profile.step)) };
    }
    const samples = estimate(view, seat, profile, random);
    // うそだと言って勝つ見込みと、もう一段上げて通る見込みを比べる
    if (last && 1 - chance(samples, last) > chance(samples, next) + profile.margin) return { type: 'doubt' };
    // 余裕があるうちは大きめに上げる
    let value = next;
    while (value < next + 30 && chance(samples, value + 1) >= 0.72) value++;
    return { type: 'bid', value };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    if (!game.actors().includes(seat)) return null;
    return decide(createGameView(game, seat), seat, profile, cpuRandom(game, seat));
}

export function runCpuStep(game, profile = PROFILES.normal, seat = cpuSeat(game)) {
    if (seat === null || game.isOver() || !game.actors().includes(seat)) return false;
    return game.applyCommand(seat, chooseCpuCommand(game, seat, profile));
}

export function suggest(game, seat) {
    return game.isOver() ? null : chooseCpuCommand(game, seat, PROFILES.strong);
}
