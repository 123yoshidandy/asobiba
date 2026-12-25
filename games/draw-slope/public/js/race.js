/**
 * オンラインの競争の進み（DOM に触れない）：同じシードから選んだ5面を順に解く
 * 今の面は、ふつうのゲームの状態（game.js）。その中の race に、面の並びと、終えた面の記録を持つ
 * 記録の1件は、解いた線の並びか、飛ばした印の 0
 */

import { createGame, applyCommand, step, segmentsOf, countOf, starsFor, lengthOf, MAX_STROKES, MAX_TICKS } from './game.js';
import { createRandom } from './random.js';

export const RACE_STAGES = 5;

export function pickStages(level, seed) {
    const random = createRandom(seed >>> 0);
    const list = Array.from({ length: countOf(level) }, (_, i) => i);
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
    }
    return list.slice(0, RACE_STAGES);
}

export function createRaceGame(level, seed) {
    const stages = pickStages(level, seed);
    const state = createGame({ level, stage: stages[0], seed });
    state.race = { stages, entries: [], clears: 0, stars: 0 };
    return state;
}

export const raceOver = (state) => state.race.entries.length >= RACE_STAGES;

// 今の面を終える（entry：解いた線か 0）。次の面があれば、同じ状態のまま次の面にする
export function advance(state, entry) {
    const { race, level, seed } = state;
    if (raceOver(state)) return false;
    if (entry) {
        race.clears++;
        race.stars += starsFor(level, state.stage, lengthOf(entry));
    }
    race.entries.push(entry ? entry.map(s => s.map(p => [p[0], p[1]])) : 0);
    if (!raceOver(state)) Object.assign(state, createGame({ level, stage: race.stages[race.entries.length], seed }));
    return true;
}

// 線を引いて落とし、ゴールするかを確かめる（同じ線なら、どこで計算しても同じ結果）
export function solves(level, stage, strokes) {
    if (!Array.isArray(strokes) || !strokes.length || strokes.length > MAX_STROKES) return false;
    const state = createGame({ level, stage });
    for (const points of strokes) if (!applyCommand(state, { type: 'stroke', points })) return false;
    applyCommand(state, { type: 'drop' });
    const segments = segmentsOf(state);
    for (let t = 0; t <= MAX_TICKS && state.phase === 'run'; t++) step(state, undefined, segments);
    return state.phase === 'clear';
}
