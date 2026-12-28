/**
 * 影はどれのルール（DOM に触れない）
 * 見本と同じ形の影（回してあるが、裏返してはいないもの）を選ぶ。全 10 問
 * 60 分の 1 秒の固定の刻みで、1問の時間を数える。問題と CPU は seed から作る
 * 操作（applyCommand）：{ type: 'pick', choice }（-1 は時間切れ）・{ type: 'next' }
 */

import { createRandom, randomInt, shuffle, hashSeed } from './random.js';
import { SHAPES } from './shapes.js';
import { bump, isSimple, nearest, raster, rotationsOf, transform, difference, reachOf, REACH } from './geometry.js';
import { cpuAnswer, normalizeCpu } from './cpu-player.js';

export const FPS = 60;
export const QUESTIONS = 10;
export const LIMIT = 20 * FPS;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
// choices：選ぶ影の数 / turn：回す角度の刻み（0 は回さない）/ gap：正解でない影が、見本と違う割合の下限と上限
export const RULES = {
    easy: { choices: 3, turn: 0, gap: [0.2, 2], plan: ['flip', 'other'] },
    normal: { choices: 4, turn: 90, gap: [0.12, 0.4], plan: ['flip', 'bump', 'bump'] },
    strong: { choices: 6, turn: 45, gap: [0.07, 0.2], plan: ['flip', 'bump', 'bump', 'flipbump', 'flipbump'] }
};
const FACTORS = [1.6, 0.55, 1.4, 0.7, 1.25, 0.8, 1.9, 0.4];
const APART = 0.04; // 選択肢どうしの違いの下限

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');

const cache = new Map();

/**
 * index 問目：{ shape（形の番号）, choices: [{ points }], answer（正解の番号） }
 * points は、そのまま描ける多角形（面積 1、中心が原点）
 */
export function questionOf({ level, seed }, index) {
    const key = `${level}:${seed}:${index}`;
    if (cache.has(key)) return cache.get(key);
    const rule = RULES[level];
    const order = shuffle(SHAPES.map((_, i) => i), createRandom(hashSeed(`shapes:${seed}`)));
    const shape = order[index % order.length];
    const random = createRandom(hashSeed(`q:${key}`));
    const base = SHAPES[shape].points;
    const rotations = rotationsOf(base);
    const turn = () => (rule.turn ? randomInt(random, 360 / rule.turn) * rule.turn : 0);
    const answerAngle = rule.turn ? (1 + randomInt(random, 360 / rule.turn - 1)) * rule.turn : 0;
    const picked = [];
    const accept = (source, flip, angle, limited) => {
        if (reachOf(source) > REACH) return false;
        const upright = transform(source, { flip });
        const gap = nearest(rotations, raster(upright));
        if (gap < rule.gap[0] || (limited && gap > rule.gap[1])) return false;
        const points = transform(source, { flip, angle });
        // 画面に出す向きでも、見本のどの向きとも違うことを確かめる（格子の丸めで値が変わるため）
        if (nearest(rotations, raster(points)) < rule.gap[0]) return false;
        const cells = raster(upright);
        if (picked.some(p => difference(p.cells, cells) < APART)) return false;
        picked.push({ points, cells });
        return true;
    };
    for (const kind of rule.plan) {
        const before = picked.length;
        if (kind === 'flip') accept(base, true, turn(), false);
        if (kind === 'bump' || kind === 'flipbump') {
            const flip = kind === 'flipbump';
            for (let n = 0; n < 40 && picked.length === before; n++) {
                const moved = bump(base, randomInt(random, base.length), FACTORS[randomInt(random, FACTORS.length)]);
                if (isSimple(moved)) accept(moved, flip, turn(), true);
            }
        }
        // 別の形（やさしいと、作れなかったときの代わり）
        for (let n = 0; n < 60 && picked.length === before; n++) {
            accept(SHAPES[randomInt(random, SHAPES.length)].points, random() < 0.5, turn(), false);
        }
    }
    const answer = randomInt(random, picked.length + 1);
    const choices = picked.map(({ points }) => ({ points }));
    choices.splice(answer, 0, { points: transform(base, { angle: answerAngle }) });
    const question = { shape, choices, answer };
    if (cache.size > 30) cache.delete(cache.keys().next().value);
    cache.set(key, question);
    return question;
}

export function createGame({ level = 'normal', seed = 1, cpu = 'none' } = {}) {
    return {
        version: 1, level: normalizeLevel(level), seed: seed >>> 0, cpu: normalizeCpu(cpu), phase: 'play', stage: 'ask',
        index: 0, frame: 0, time: 0, picked: null, score: 0, correct: 0, cpuScore: 0, cpuCorrect: 0, last: null, log: []
    };
}

export const pointsFor = (correct, frames) => (correct ? 100 + Math.floor(Math.max(0, 10 * FPS - frames) * 10 / FPS) : 0);

export function step(state, emit) {
    if (state.phase !== 'play' || state.stage !== 'ask') return;
    state.frame++;
    if (state.frame >= LIMIT) applyCommand(state, { type: 'pick', choice: -1 }, emit);
}

export function applyCommand(state, command, emit) {
    if (state.phase !== 'play') return false;
    if (command?.type === 'pick' && state.stage === 'ask') {
        const question = questionOf(state, state.index);
        const { choice } = command;
        if (!Number.isInteger(choice) || choice < -1 || choice >= question.choices.length) return false;
        const right = choice === question.answer;
        const points = pointsFor(right, state.frame);
        state.picked = choice;
        state.score += points;
        state.correct += right ? 1 : 0;
        state.last = { right, points, cpu: null };
        if (state.cpu !== 'none') {
            const rival = cpuAnswer(state.seed, state.index, state.cpu);
            const gain = pointsFor(rival.right, rival.frames);
            state.cpuScore += gain;
            state.cpuCorrect += rival.right ? 1 : 0;
            state.last.cpu = { right: rival.right, points: gain, frames: rival.frames };
        }
        state.time += state.frame;
        state.stage = 'show';
        state.log.push(['pick', state.frame, choice]);
        emit?.({ type: 'answer', right, choice });
        return true;
    }
    if (command?.type === 'next' && state.stage === 'show') {
        state.log.push(['next']);
        if (state.index + 1 >= QUESTIONS) {
            state.phase = 'over';
            emit?.({ type: 'over' });
            return true;
        }
        state.index++;
        state.stage = 'ask';
        state.frame = 0;
        state.picked = null;
        state.last = null;
        return true;
    }
    return false;
}

export function replay(setup, log) {
    const state = createGame(setup);
    for (const [type, frame, choice] of log) {
        if (type === 'pick') state.frame = frame;
        applyCommand(state, { type, choice });
    }
    return state;
}

export const outcomeOf = (state) => ({ score: state.score, won: state.cpu === 'none' ? state.correct >= 7 : state.score > state.cpuScore, draw: state.cpu !== 'none' && state.score === state.cpuScore });

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level) || !['ask', 'show'].includes(saved.stage)) return null;
    if (!Number.isInteger(saved.index) || saved.index < 0 || saved.index >= QUESTIONS || !Array.isArray(saved.log)) return null;
    if (![saved.seed, saved.frame, saved.time, saved.score, saved.correct, saved.cpuScore, saved.cpuCorrect].every(Number.isFinite)) return null;
    return { ...JSON.parse(JSON.stringify(saved)), cpu: normalizeCpu(saved.cpu) };
}
