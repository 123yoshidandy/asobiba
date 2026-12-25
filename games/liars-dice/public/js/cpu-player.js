/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、自分のサイコロと、公開された情報（だれが何個持っているか・このラウンドの宣言）だけ
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 宣言の信憑性：「全員のサイコロに◯が△個以上ある」が本当である確率を、自分の目と、見えないサイコロ（目ごとに 1/6、
 *   1がワイルドなら 1/3）の二項分布の足し合わせで厳密に出す。宣言した人のサイコロは、その目を持っていそうなので、
 *   当たる確率を `trust` の分だけ高く見る（つよいは、その目を宣言したほかの人も同じように見る）
 * - 手番：宣言が本当である確率が `doubtLine` より低ければ「ウソだ」。そうでなければ、本当である確率が `raiseLine` 以上の
 *   宣言のうち、いちばん小さい宣言に上げる（自分の持っている目を優先）。ときどき `bluff` の確率で、持っていない目でもはったりを言う。
 *   上げられる宣言がなければ「ウソだ」。最初の宣言は、いちばん多く持っている目で、`openLine` 以上の確率で本当と言える最大の個数
 * - つよい：ふつうと同じ推し量りで、宣言した人の読みを深く（trust 0.1→0.6、その目を宣言したほかの人も読む）、線の揺れとはったりをなくし、最初の宣言を堅くしたもの
 *   （4人戦 つよい1・ふつう3 で、つよい 44%・ふつう 19% ずつ。はったりは、勝率を下げたので外した）
 * - ぴったり（game.spot）：個数がちょうどである確率が `spotLine` 以上で、上げる先や疑いより分がよければ指摘する
 * - やさしい：通る手からほぼ無作為に選ぶ（1手ごとに15%だけ、ふつうの手）
 */

import { createRandom } from './random.js';
import { FACES, DICE_EACH, bidRank } from './game.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    normal: { trust: 0.1, trustAll: false, doubtLine: 0.3, raiseLine: 0.45, bluff: 0.06, bluffLine: 0.2, openLine: 0.85, noise: 0.1, spotLine: 0.3 },
    strong: { trust: 0.6, trustAll: true, doubtLine: 0.3, raiseLine: 0.45, bluff: 0, bluffLine: 0.25, openLine: 0.95, noise: 0, spotLine: 0.34 },
    easy: { random: true, sensible: 0.15 }, // ほぼでたらめ。sensible の確率でだけ、ふつうの手
    random: { random: true } // でたらめに選ぶ（強さを測る比較用）
};

export { CPU_LEVELS };

// 旧い強さの id（保存・部屋の設定に残っているもの）を今の3段階に直す
export const normalizeLevel = createNormalizeLevel();

export const isCpuTurn = (game) => !game.isOver() && game.actors().some(s => game.players[s].isCPU);
export const cpuActor = (game) => game.actors().find(s => game.players[s].isCPU) ?? null;

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// 当たる確率が ps（サイコロ1個ずつ）の見えないサイコロのうち、need 個以上が当たる確率
function tailChance(ps, need) {
    if (need <= 0) return 1;
    if (ps.length < need) return 0;
    let dist = [1];
    for (const p of ps) {
        const next = new Array(dist.length + 1).fill(0);
        dist.forEach((v, k) => {
            next[k] += v * (1 - p);
            next[k + 1] += v * p;
        });
        dist = next;
    }
    return dist.slice(need).reduce((s, v) => s + v, 0);
}

// 宣言 bid が本当である確率（seat から見て）。current は、今の宣言（ほかの人の宣言）を測るとき
export function truthChance(game, seat, bid, profile, current = false) {
    const { count, face } = bid;
    const base = game.wild && face !== 1 ? 1 / 3 : 1 / 6;
    const need = count - game.matchesOf(seat, face);
    if (need <= 0) return 1;
    // その目を宣言した人のサイコロは、持っていそうと見る
    const trusted = new Set();
    if (profile.trustAll) game.bids.filter(b => b.face === face && b.seat !== seat).forEach(b => trusted.add(b.seat));
    else if (current && game.bid?.face === face && game.bid.seat !== seat) trusted.add(game.bid.seat);
    const ps = [];
    for (const p of game.players) {
        if (p.id === seat || p.out) continue;
        const q = trusted.has(p.id) ? base + (1 - base) * profile.trust : base;
        for (let i = 0; i < p.count; i++) ps.push(q);
    }
    return tailChance(ps, need);
}

// 今の宣言より大きい宣言を、小さい順に（個数は今の宣言から maxStep 個上までに絞る）
export function validBids(game, maxStep = 3) {
    const total = game.totalDice();
    const from = game.bid ? game.bid.count : 1;
    const list = [];
    for (let count = from; count <= Math.min(total, from + maxStep); count++) {
        for (let face = 1; face <= FACES; face++) {
            if (game.isValidBid({ count, face })) list.push({ count, face });
        }
    }
    return list.sort((a, b) => bidRank(a) - bidRank(b));
}

// いちばん小さい、通る宣言（なければ null）
export function lowestBid(game) {
    return validBids(game, game.totalDice())[0] ?? null;
}

// 宣言の個数が「ちょうど」である確率（seat から見て）
export function exactChance(game, seat, bid, profile) {
    return truthChance(game, seat, bid, profile, true) - truthChance(game, seat, { count: bid.count + 1, face: bid.face }, profile, true);
}

function randomCommand(game, random) {
    if (game.spot && game.bid && random() < 0.05) return { type: 'spot' };
    if (game.bid && (random() < 0.35 || !lowestBid(game))) return { type: 'doubt' };
    if (!game.bid) {
        const count = 1 + Math.floor(random() * Math.max(1, Math.floor(game.totalDice() / 3)));
        return { type: 'bid', count, face: 1 + Math.floor(random() * FACES) };
    }
    const options = validBids(game, 1);
    const pick = options[Math.floor(random() * options.length)] ?? lowestBid(game);
    return { type: 'bid', ...pick };
}

function firstBid(game, seat, profile, random) {
    const mine = Array.from({ length: FACES }, (_, i) => ({ face: i + 1, n: game.matchesOf(seat, i + 1), r: random() }));
    mine.sort((a, b) => b.n - a.n || a.r - b.r);
    const face = mine[0].face;
    let best = { count: 1, face };
    for (let count = 1; count <= game.totalDice(); count++) {
        if (truthChance(game, seat, { count, face }, profile) >= profile.openLine) best = { count, face };
        else break;
    }
    return { type: 'bid', ...best };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    const random = cpuRandom(game, seat);
    // やさしい：1手ごとに15%だけ、ふつうの手
    if (profile.sensible !== undefined && random() < profile.sensible) profile = PROFILES.normal;
    if (profile.random) return randomCommand(game, random);
    const noise = () => (profile.noise ? (random() - 0.5) * 2 * profile.noise : 0);
    const current = game.bid;
    if (!current) return firstBid(game, seat, profile, random);
    // 宣言が本当である確率が低ければ、疑う
    const truth = truthChance(game, seat, current, profile, true);
    if (game.spot && profile.spotLine !== undefined && wantsSpot(game, seat, truth, profile)) return { type: 'spot' };
    if (truth + noise() < profile.doubtLine) return { type: 'doubt' };
    const options = validBids(game).map(bid => ({ ...bid, q: truthChance(game, seat, bid, profile) + noise(), held: game.matchesOf(seat, bid.face) > 0 }));
    // はったり：持っていない目でも、本当らしくなくはない宣言まで上げる
    const bluff = profile.bluff && random() < profile.bluff;
    const pick = bluff
        ? options.find(o => !o.held && o.q >= profile.bluffLine)
        : options.find(o => o.held && o.q >= profile.raiseLine) ?? options.find(o => o.q >= profile.raiseLine);
    if (pick) return { type: 'bid', count: pick.count, face: pick.face };
    return { type: 'doubt' };
}

// ぴったりを言うか：当たる見込みがあり、上げる・疑うより分がよいとき。サイコロが満杯だと戻らないので、ほかが悪いときだけ
function wantsSpot(game, seat, truth, profile) {
    const exact = exactChance(game, seat, game.bid, profile);
    if (exact < profile.spotLine) return false;
    const best = Math.max(0, ...validBids(game).map(bid => truthChance(game, seat, bid, profile)));
    const full = game.players[seat].count >= DICE_EACH;
    return exact >= 1 - truth && exact >= (full ? best : best - 0.2);
}

// 人の席のおすすめの手（ヒント）。CPU（ふつう）と同じ判断（自分のサイコロと公開された情報だけ）。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.normal);
}

// CPU の1手を進める。選んだ手が通らなければ、単純な手で進める（止まらないように）
export function runCpuStep(game, seat = cpuActor(game), profile = PROFILES.normal) {
    if (seat === null || game.isOver() || !game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    const low = lowestBid(game);
    return [...(low ? [{ type: 'bid', ...low }] : []), { type: 'doubt' }, { type: 'bid', count: 1, face: 1 }].some(c => game.applyCommand(seat, c));
}
