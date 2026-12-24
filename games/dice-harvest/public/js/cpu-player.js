/**
 * CPU の手を決める（DOM に依存しない）
 * - サイコロの先の目は見ない（目の出る確率だけで考える）。ゲームの乱数は使わず、やさしい・ふつうの迷いは、シードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：打てる手からほぼでたらめに選ぶ（取れるときは、取ることが多い）
 * - ふつう：点が伸びる目を選び、取れるようになったらすぐ止める
 * - つよい：このあと振り直した場合の、得（取る点・奪う点）と損（失敗で返す点）の期待値を全部の目の出方で計算して決める
 * - ヒント：つよいと同じ
 */

import { DICE, STAR, FACES, faceValue, tilePoints } from './game.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'easy' },
    normal: { kind: 'normal' },
    strong: { kind: 'strong' },
    hint: { kind: 'strong' },
    random: { kind: 'random' }  // 比較用
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ Math.imul(seat + 1, 40503)) >>> 0);

// ---- 目の出方の表 ----

// n 個振ったときの出方：[{ counts: [目1の数, …, 目6の数], p }]
const factorial = (n) => (n <= 1 ? 1 : n * factorial(n - 1));
const OUTCOMES = Array.from({ length: DICE + 1 }, (_, n) => {
    const list = [];
    const counts = Array(6).fill(0);
    const walk = (face, left) => {
        if (face === 5) {
            counts[5] = left;
            list.push({ counts: [...counts], p: counts.reduce((q, c) => q / factorial(c), factorial(n)) / 6 ** n });
            return;
        }
        for (let c = 0; c <= left; c++) {
            counts[face] = c;
            walk(face + 1, left - c);
        }
    };
    walk(0, n);
    return list;
});

// ---- 期待値の計算（つよい） ----

// 合計は、37 より大きくても同じ扱い（タイルは 36 まで）
const CAP = 37;
const bit = (face) => 1 << (face - 1);

function createSolver(game, seat) {
    const center = game.center;
    const mine = game.players[seat].stack;
    const tops = game.players.filter(p => p.id !== seat).map(p => p.stack.at(-1)).filter(t => t !== undefined);
    // 失敗の損：返すタイルの点と、場の裏返るタイル（少しだけ）
    const bustValue = -(mine.length ? tilePoints(mine.at(-1)) * 1.3 : 0.1);
    // 止めたときの得：奪うと、相手が減る分も数える。取れなければ null
    const stopValue = (total, star) => {
        if (!star) return null;
        let best = null;
        const under = center.filter(t => t <= total);
        if (under.length) best = tilePoints(Math.max(...under)) + 0.02 * Math.max(...under) / 36;
        if (tops.includes(total)) best = Math.max(best ?? 0, tilePoints(total) * 1.8);
        return best;
    };
    const memo = new Map();
    // 取り置いたあと（振るか止めるか）の価値
    const value = (total, mask, n) => {
        const key = (total * 64 + mask) * 9 + n;
        let found = memo.get(key);
        if (found !== undefined) return found;
        const stop = stopValue(total, (mask & bit(STAR)) !== 0);
        const roll = n > 0 ? rollValue(total, mask, n) : null;
        found = stop === null ? (roll ?? bustValue) : roll === null ? stop : Math.max(stop, roll);
        memo.set(key, found);
        return found;
    };
    const rollValue = (total, mask, n) => {
        let sum = 0;
        for (const { counts, p } of OUTCOMES[n]) {
            let best = null;
            for (const face of FACES) {
                const c = counts[face - 1];
                if (c === 0 || mask & bit(face)) continue;
                const v = value(Math.min(CAP, total + c * faceValue(face)), mask | bit(face), n - c);
                if (best === null || v > best) best = v;
            }
            sum += p * (best ?? bustValue);
        }
        return sum;
    };
    return { value, rollValue, stopValue };
}

const maskOf = (faces) => faces.reduce((mask, f) => mask | bit(f), 0);
const countOf = (list, face) => list.filter(f => f === face).length;

// 止める手（場から取るか、奪うか）。なければ null
function stopCommand(game) {
    const tile = game.takable();
    const from = game.stealable()[0];
    if (from !== undefined && (tile === null || tilePoints(game.players[from].stack.at(-1)) * 1.8 >= tilePoints(tile))) return { type: 'steal', from };
    return tile === null ? null : { type: 'take' };
}

function decideStrong(game, seat) {
    const solver = createSolver(game, seat);
    if (game.phase === 'pick') {
        let best = null;
        for (const face of game.pickable()) {
            const c = countOf(game.rolled, face);
            const v = solver.value(Math.min(CAP, game.total() + c * faceValue(face)), maskOf([...game.kept, face]), game.diceLeft() - c);
            if (!best || v > best.v) best = { face, v };
        }
        return { type: 'keep', face: best.face };
    }
    const stop = stopCommand(game);
    if (!stop) return { type: 'roll' };
    if (game.diceLeft() === 0) return stop;
    const gain = solver.stopValue(Math.min(CAP, game.total()), true);
    return solver.rollValue(Math.min(CAP, game.total()), maskOf(game.kept), game.diceLeft()) > gain ? { type: 'roll' } : stop;
}

function decideNormal(game, random) {
    if (game.phase === 'pick') {
        // 点の伸びが大きい目。星がまだなければ、星を重く見る。サイコロを使いすぎるのは少し嫌う
        const score = (face) => {
            const c = countOf(game.rolled, face);
            return c * faceValue(face) - c * 1.6 + (face === STAR && !game.hasStar() ? 3 : 0) + random() * 1.5;
        };
        let best = null;
        for (const face of game.pickable()) {
            const v = score(face);
            if (!best || v > best.v) best = { face, v };
        }
        return { type: 'keep', face: best.face };
    }
    return stopCommand(game) ?? { type: 'roll' };
}

function decideEasy(game, random) {
    if (game.phase === 'pick') {
        const faces = game.pickable();
        return { type: 'keep', face: faces[Math.floor(random() * faces.length)] };
    }
    const stop = stopCommand(game);
    if (stop && (game.diceLeft() === 0 || random() < 0.7)) return stop;
    return { type: 'roll' };
}

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    if (profile.kind === 'strong') return decideStrong(game, seat);
    const random = cpuRandom(game, seat);
    if (profile.kind === 'normal') return decideNormal(game, random);
    return decideEasy(game, random);
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal, { at = null } = {}) {
    const command = choose(game, seat, profile);
    if (!command) return false;
    if (game.applyCommand(seat, { ...command, at })) return true;
    return game.applyCommand(seat, { ...game.autoCommand(), at });
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return choose(game, seat, PROFILES.hint);
}
