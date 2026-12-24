/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビュー（調べた結果と方角の記録。潜る側は自分の場所）だけ。探す側の CPU は潜水艦の場所を知らない
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う
 * - easy（やさしい）：ほとんどでたらめ。15% だけふつう
 * - normal（ふつう）：いそうな升目を目安に、ソナーと方位を使う。潜るときは、行き先の候補が広くなる方角を選ぶ
 * - strong（つよい）：すべての調べ方を比べ、残る候補がいちばん少なくなる手を選ぶ。潜るときは、探す側の見込みが低い升目へ
 */

import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { beliefOf, stepBelief, candidatesOf, answerOf, destinations, colOf, rowOf, ringDistance } from './rules.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 },
    normal: { blunder: 0.1, simple: true },
    strong: { deep: true },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用）
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x6A09E667) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const pickAny = (list, random) => list[Math.floor(random() * list.length)];
const toCommand = ({ kind, cell, axis }) => (kind === 'bearing' ? { type: kind, cell, axis } : { type: kind, cell });

const allQueries = (size) => Array.from({ length: size * size }, (_, cell) => [
    { kind: 'sonar', cell }, { kind: 'bearing', cell, axis: 'x' }, { kind: 'bearing', cell, axis: 'y' }, { kind: 'charge', cell }
]).flat();

// このあとかかる手数のおおよその見込み（命中なら0、残りは候補の数の対数）。小さいほどよい
function expectedLeft(size, p, query, candidates) {
    const groups = new Map();
    for (const cell of candidates) {
        const answer = answerOf(size, query, cell);
        const g = groups.get(answer) ?? { p: 0, n: 0 };
        g.p += p[cell];
        g.n++;
        groups.set(answer, g);
    }
    let total = 0;
    for (const [answer, g] of groups) if (answer !== 'hit') total += g.p * (1 + Math.log2(g.n));
    return total;
}

const mostLikely = (p, candidates) => candidates.reduce((a, b) => (p[b] > p[a] ? b : a));

function searchCommand(view, random, profile) {
    const { size } = view;
    if (profile.random) return toCommand(pickAny(allQueries(size), random));
    const p = beliefOf(size, view.history);
    let candidates = candidatesOf(p);
    if (candidates.length === 0) candidates = [...p.keys()];
    if (profile.deep) {
        let best = null;
        for (const query of allQueries(size)) {
            const value = expectedLeft(size, p, query, candidates) + random() * 1e-6;
            if (!best || value < best.value) best = { query, value };
        }
        return toCommand(best.query);
    }
    if (profile.blunder && random() < profile.blunder) return toCommand(pickAny(allQueries(size), random));
    const top = mostLikely(p, candidates);
    if (candidates.length <= 3 || p[top] >= 0.3) return { type: 'charge', cell: top };
    if (random() < 0.5) return { type: 'sonar', cell: pickAny(candidates, random) };
    // 候補の幅が広い向きを、真ん中の候補で二つに分ける
    const spread = (of) => new Set(candidates.map(c => of(size, c))).size;
    const axis = spread(colOf) >= spread(rowOf) ? 'x' : 'y';
    const of = axis === 'x' ? colOf : rowOf;
    const sorted = [...candidates].sort((a, b) => of(size, a) - of(size, b));
    return { type: 'bearing', cell: sorted[Math.floor(sorted.length / 2)], axis };
}

function moveCommand(view, random, profile) {
    const moves = destinations(view.size, view.sub);
    if (profile.random || (profile.blunder && random() < profile.blunder)) return { type: 'move', cell: pickAny(moves, random).cell };
    const p = beliefOf(view.size, view.history);
    const last = view.history.findLast(e => e.kind !== 'move');
    let best = null;
    for (const move of moves) {
        const after = stepBelief(view.size, p, { kind: 'move', dir: move.dir });
        const spread = candidatesOf(after).length;
        // ふつう：候補が広がる方角へ。つよい：探す側の見込みが低く、さっき調べた所から遠い升目へ
        const value = profile.deep
            ? -after[move.cell] * 100 + spread * 0.15 + (last ? Math.min(ringDistance(view.size, last.cell, move.cell), 3) * 0.3 : 0) + random() * 1.5
            : spread + random() * 3;
        if (!best || value > best.value) best = { cell: move.cell, value };
    }
    return { type: 'move', cell: best.cell };
}

export function decide(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    if (view.phase === 'place') return { type: 'place', cell: Math.floor(random() * view.size * view.size) };
    if (view.phase === 'move') return moveCommand(view, random, profile);
    return searchCommand(view, random, profile);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(createGameView(game, seat, { since: game.logTotal }), cpuRandom(game, seat), profile);
}

export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = game.phase === 'move' ? { type: 'move', cell: destinations(game.size, game.sub)[0].cell }
        : { type: game.phase === 'place' ? 'place' : 'charge', cell: 0 };
    return game.applyCommand(seat, fallback);
}

// ヒント：人が操作する番に、「つよい」の CPU が選ぶ手を返す。状態は変えない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
