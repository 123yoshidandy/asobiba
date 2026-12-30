/**
 * CPU の手を決める（DOM に依存しない）
 * これから出る目と札の山は見ない。ゲームの乱数は使わず、迷いと試し打ちは、シードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：出た目からでたらめに選ぶ
 * - ふつう：今置いた形のまま終わったら、いちばん得な目を選ぶ
 * - つよい：目ごとに、この回の残りを何回も試して、受け取り（最後の回は勝ち負け）がよくなる目を選ぶ（search.js。回数で打ち切る）
 * - ヒント：目ごとに80回ずつ試して、受け取りの差が大きい目を選ぶ
 */

import { SHOPS, payout } from './game.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { searchFace } from './search.js';

export const PROFILES = {
    easy: { kind: 'easy' },
    normal: { kind: 'normal' },
    // search：budget は試し打ちの回数の目安、rival は試し打ちの中でほかの人の得を嫌う強さ、keep はサイコロを残す重み、
    // against と top は途中の回で引くほかの人の受け取り（top は一番多い人を見る割合）、margin は最後の回で勝ち負けに金額の差を足す割合
    strong: { kind: 'strong', search: { budget: 60000, rival: 1.2, keep: 1, against: 0.7, top: 0.7, margin: 0.02 } },
    hint: { kind: 'strong', trials: 80 }
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ Math.imul(seat + 1, 40503)) >>> 0);

const countFaces = (list) => {
    const counts = Array(SHOPS).fill(0);
    for (const f of list) counts[f]++;
    return counts;
};

// 店1つの受け取りを、自分の得（相手の受け取りは少し引く）にする。白の分は引かない
function shopValue(shop, seat, players) {
    let value = 0;
    for (const { who, value: v } of payout(shop.counts, shop.notes)) {
        if (who === seat) value += v;
        else if (who < players) value -= v / (players - 1) * 0.7;
    }
    return value;
}

// 出た目（own・white は目ごとの個数）から、今の形でいちばん得な目を選ぶ
function greedyFace(shops, seat, players, own, white, noise) {
    let best = null;
    for (let face = 0; face < SHOPS; face++) {
        if (!own[face] && !white[face]) continue;
        const shop = shops[face];
        const before = shopValue(shop, seat, players);
        shop.counts[seat] += own[face];
        shop.counts[players] += white[face];
        let value = shopValue(shop, seat, players) - before;
        shop.counts[seat] -= own[face];
        shop.counts[players] -= white[face];
        // サイコロは残すほど、あとで動ける
        value -= (own[face] + white[face]) * 0.35;
        if (noise) value += noise() * 2;
        if (!best || value > best.value) best = { face, value };
    }
    return best.face;
}

// この回の残りを1回ぶん試して、seat の得を返す
function playOut(shops, dice, seat, players, from, random) {
    let turn = from;
    let left = dice.reduce((sum, d) => sum + d.own + d.white, 0);
    while (left > 0) {
        const d = dice[turn];
        if (d.own + d.white > 0) {
            const own = Array(SHOPS).fill(0);
            const white = Array(SHOPS).fill(0);
            for (let i = 0; i < d.own; i++) own[Math.floor(random() * SHOPS)]++;
            for (let i = 0; i < d.white; i++) white[Math.floor(random() * SHOPS)]++;
            const face = greedyFace(shops, turn, players, own, white, null);
            shops[face].counts[turn] += own[face];
            shops[face].counts[players] += white[face];
            d.own -= own[face];
            d.white -= white[face];
            left -= own[face] + white[face];
        }
        turn = (turn + 1) % players;
    }
    return shops.reduce((sum, shop) => sum + shopValue(shop, seat, players), 0);
}

function strongFace(game, seat, trials) {
    const players = game.players.length;
    const own = countFaces(game.rolled.own);
    const white = countFaces(game.rolled.white);
    const faces = Array.from({ length: SHOPS }, (_, f) => f).filter(f => own[f] || white[f]);
    if (faces.length === 1) return faces[0];
    const seed = Math.floor(cpuRandom(game, seat)() * 2 ** 32);
    let best = null;
    for (const face of faces) {
        // どの目も同じ乱数の並びで試し、差を比べやすくする
        const random = createRandom(seed);
        let total = 0;
        for (let t = 0; t < trials; t++) {
            const shops = game.shops.map(s => ({ notes: s.notes, counts: [...s.counts] }));
            const dice = game.players.map(p => ({ own: p.dice, white: p.white }));
            shops[face].counts[seat] += own[face];
            shops[face].counts[players] += white[face];
            dice[seat].own -= own[face];
            dice[seat].white -= white[face];
            total += playOut(shops, dice, seat, players, (seat + 1) % players, random);
        }
        if (!best || total > best.total) best = { face, total };
    }
    return best.face;
}

function searched(game, seat, opts) {
    const own = countFaces(game.rolled.own);
    const white = countFaces(game.rolled.white);
    const faces = Array.from({ length: SHOPS }, (_, f) => f).filter(f => own[f] || white[f]);
    if (faces.length === 1) return faces[0];
    const seed = Math.floor(cpuRandom(game, seat)() * 2 ** 32);
    return searchFace(game, seat, faces, own, white, seed, opts, createRandom);
}

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    if (game.phase === 'roundEnd') return { type: 'next' };
    if (game.phase === 'roll') return { type: 'roll' };
    if (profile.search) return { type: 'place', face: searched(game, seat, profile.search) };
    if (profile.kind === 'strong') return { type: 'place', face: strongFace(game, seat, profile.trials) };
    const random = cpuRandom(game, seat);
    if (profile.kind === 'easy') {
        const faces = [...new Set([...game.rolled.own, ...game.rolled.white])];
        return { type: 'place', face: faces[Math.floor(random() * faces.length)] };
    }
    const shops = game.shops.map(s => ({ notes: s.notes, counts: [...s.counts] }));
    return { type: 'place', face: greedyFace(shops, seat, game.players.length, countFaces(game.rolled.own), countFaces(game.rolled.white), random) };
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const command = choose(game, seat, profile);
    return command ? game.applyCommand(seat, command) : false;
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return choose(game, seat, PROFILES.hint);
}
