/**
 * CPU の手（DOM に依存しない）
 * - やさしい：半分はでたらめ。残りは、近道だけを見る
 * - ふつう：自分と相手の「あと何本」を比べる。少し迷う
 * - つよい：道の多さ（抵抗）を比べ、相手の返しまで読む。最初の1本が中ほどなら色を入れ替える
 * 先手は必ず勝てる形の遊びだが、必勝の手順は使わない
 */
import { board, distance, resistance, winPath } from './board.js';
import { createRandom, randomInt } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

export const PROFILES = {
    easy: { random: 0.5, resist: false, noise: 1.5, replies: 0 },
    normal: { random: 0, resist: false, noise: 1.2, replies: 0 },
    strong: { random: 0, resist: true, noise: 0, replies: 10 }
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

// color にとっての良さ（次は相手の番）
function score(owner, color, size, resist) {
    if (resist) {
        return Math.log(resistance(owner, 1 - color, size) + 0.01) - Math.log(resistance(owner, color, size) + 0.01);
    }
    return distance(owner, 1 - color, size) - distance(owner, color, size) * 1.05;
}

const centerGap = (size, at) => {
    const b = board(size);
    const p = b.points[at];
    return Math.abs(p.x - b.n) + Math.abs(p.y - b.n);
};

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    if (!game.actors().includes(seat)) return null;
    const random = cpuRandom(game, seat);
    const { size } = game.options;
    const owner = [...game.state.owner];
    const color = game.colorOf(seat);
    if (game.canSwap(seat) && profile.replies && centerGap(size, game.state.last) <= size - 2) return { type: 'swap' };
    const empty = owner.flatMap((c, at) => (c === null ? [at] : []));
    // 入れ替えがあるときの1本目は、強すぎない所へ
    if (profile.replies && game.options.swap && game.state.moves === 0) {
        const mild = empty.filter(at => { const g = centerGap(size, at); return g >= size - 1 && g <= size; });
        return { type: 'place', at: mild[randomInt(random, mild.length)] };
    }
    const place = (at, c) => { owner[at] = c; };
    // 勝ちがあれば決め、相手の次の勝ちは止める（でたらめの手より先）
    for (const c of [color, 1 - color]) {
        for (const at of empty) {
            place(at, c);
            const wins = winPath(owner, c, size);
            place(at, null);
            if (wins && (c === color || profile.replies || random() < 0.6 || !profile.random)) return { type: 'place', at };
        }
    }
    if (profile.random && random() < profile.random) return { type: 'place', at: empty[randomInt(random, empty.length)] };
    const ranked = empty.map(at => {
        place(at, color);
        const value = score(owner, color, size, profile.resist) + (random() - 0.5) * profile.noise - centerGap(size, at) * 0.001;
        place(at, null);
        return { at, value };
    }).sort((a, b) => b.value - a.value);
    if (!profile.replies) return { type: 'place', at: ranked[0].at };
    // 相手の良い返しを調べ、いちばん悪くならない手を選ぶ
    const threats = empty.map(at => {
        place(at, 1 - color);
        const value = score(owner, 1 - color, size, true);
        place(at, null);
        return { at, value };
    }).sort((a, b) => b.value - a.value).slice(0, profile.replies).map(t => t.at);
    let best = null;
    for (const move of ranked.slice(0, profile.replies)) {
        place(move.at, color);
        let worst = Infinity;
        for (const at of threats) {
            if (owner[at] !== null) continue;
            place(at, 1 - color);
            // 自分の番に戻った形で比べる
            worst = Math.min(worst, score(owner, color, size, true));
            place(at, null);
        }
        place(move.at, null);
        const value = worst + move.value * 0.5;
        if (!best || value > best.value) best = { at: move.at, value };
    }
    return { type: 'place', at: best.at };
}

export function runCpuStep(game, profile = PROFILES.normal, seat = cpuSeat(game)) {
    if (seat === null || game.isOver() || !game.actors().includes(seat)) return false;
    return game.applyCommand(seat, chooseCpuCommand(game, seat, profile));
}

export function suggest(game, seat) {
    return game.isOver() ? null : chooseCpuCommand(game, seat, PROFILES.strong);
}
