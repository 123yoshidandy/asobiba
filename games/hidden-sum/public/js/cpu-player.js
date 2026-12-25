/**
 * CPU の宣言（DOM に依存しない）。自分の席のビューだけを見る
 * - 見えていない札（自分と中央）を、残りの札から何度も引いてみて、合計の見込みを数える
 * - やさしい：見える合計に気分の数を足して比べる。ふつう：見込みだけで決める
 *   つよい：ほかの人の宣言から、自分の札の大きさも読む
 */
import { createGameView } from './game-view.js';
import { createRandom, randomInt } from './random.js';
import { DECK, totalOf, numberOf } from './cards.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

export const PROFILES = {
    easy: { samples: 0 },
    normal: { samples: 250, infer: false, margin: 0.14 },
    strong: { samples: 900, infer: true, margin: 0.06, push: 1.1 }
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

// 合計の見込み：[{ total, weight }]
export function estimate(view, seat, profile, random) {
    const pool = unseen(view);
    const others = view.players.filter(p => p.card !== null);
    const mean = pool.reduce((a, c) => a + numberOf(c), 0) / pool.length;
    const samples = [];
    for (let k = 0; k < profile.samples; k++) {
        const rest = pool.slice();
        const take = () => (rest.length ? rest.splice(randomInt(random, rest.length), 1)[0] : null);
        const mine = take();
        const center = take();
        const { total } = totalOf([mine, center, ...others.map(p => p.card)], take);
        let weight = 1;
        if (profile.infer) {
            // ほかの人は、自分の札を知らないまま、見える札に合う数を言っているはず
            for (const b of view.bids) {
                if (b.seat === seat) continue;
                const them = view.players[b.seat].card;
                const seen = others.reduce((a, p) => a + numberOf(p.card), 0) - numberOf(them) + numberOf(mine);
                const over = Math.max(0, b.value - (seen + mean * 2 + 4));
                weight *= Math.exp(-(over * over) / 200);
            }
        }
        samples.push({ total, weight });
    }
    return samples;
}

const chance = (samples, value) => {
    let all = 0;
    let hit = 0;
    for (const s of samples) {
        all += s.weight;
        if (s.total >= value) hit += s.weight;
    }
    return all ? hit / all : 0;
};

export function decide(view, seat, profile, random) {
    const last = view.bids.at(-1)?.value ?? 0;
    const next = Math.max(1, last + 1);
    if (!profile.samples) {
        const seen = view.players.reduce((a, p) => a + numberOf(p.card), 0);
        if (last && last > seen + randomInt(random, 22) - 4) return { type: 'doubt' };
        return { type: 'bid', value: next + randomInt(random, 4) };
    }
    const samples = estimate(view, seat, profile, random);
    // うそだと言って勝つ見込みと、もう一段上げて通る見込みを比べる
    if (last && 1 - chance(samples, last) > chance(samples, next) + profile.margin) return { type: 'doubt' };
    // 余裕があるうちは大きめに上げる（push が 1 を超えるつよいは、手の内を見せないように1ずつ上げる）
    let value = next;
    while (value < next + 30 && chance(samples, value + 1) >= (profile.push ?? 0.72)) value++;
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
