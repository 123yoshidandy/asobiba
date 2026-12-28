import { describe, it, expect } from 'vitest';
import { LEVELS, RULES, QUESTIONS, LIMIT, createGame, questionOf, applyCommand, step, replay, restore, outcomeOf } from '../public/js/game.js';
import { SHAPES } from '../public/js/shapes.js';
import { rotationsOf, nearest, raster, isSimple } from '../public/js/geometry.js';
import { normalizeStats, recordGame } from '../public/js/stats.js';

function play(level, seed, cpu) {
    const state = createGame({ level, seed, cpu });
    while (state.phase === 'play') {
        if (state.stage === 'show') applyCommand(state, { type: 'next' });
        else {
            for (let i = 0; i < 90; i++) step(state);
            applyCommand(state, { type: 'pick', choice: questionOf(state, state.index).answer });
        }
    }
    return state;
}

describe('問題', () => {
    it('回して見本に重なるのは、正解の影だけ', () => {
        for (const level of LEVELS) {
            for (let seed = 1; seed <= 3; seed++) {
                for (let index = 0; index < QUESTIONS; index++) {
                    const question = questionOf({ level, seed }, index);
                    expect(question.choices).toHaveLength(RULES[level].choices);
                    const rotations = rotationsOf(SHAPES[question.shape].points);
                    question.choices.forEach((choice, i) => {
                        const gap = nearest(rotations, raster(choice.points));
                        if (i === question.answer) expect(gap).toBeLessThan(0.03);
                        else expect(gap).toBeGreaterThanOrEqual(RULES[level].gap[0]);
                    });
                }
            }
        }
    });

    it('形の辺は交わらない', () => {
        expect(SHAPES.every(shape => isSimple(shape.points))).toBe(true);
    });

    it('時間切れはまちがいになる', () => {
        const state = createGame({ seed: 2 });
        for (let i = 0; i < LIMIT; i++) step(state);
        expect([state.stage, state.picked, state.score]).toEqual(['show', -1, 0]);
    });
});

describe('記録からの再現', () => {
    it('自動対局が最後まで進み、同じ記録から同じ局面になる', () => {
        for (const level of LEVELS) {
            const state = play(level, 5, 'strong');
            expect(state.correct).toBe(QUESTIONS);
            expect(replay(state, state.log)).toEqual(state);
        }
    });

    it('途中の保存を読み直せる。壊れた保存は読まない', () => {
        const state = createGame({ seed: 3, cpu: 'easy' });
        step(state);
        expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
        expect(restore({ version: 1, phase: 'play' })).toBeNull();
        const stats = normalizeStats(null);
        expect(recordGame(stats, 'normal', { score: 90, won: true }).best).toBe(true);
    });
});

describe('引き分け', () => {
    it('CPU と同点のときだけ引き分けにする（終わりの音を分ける）', () => {
        expect(outcomeOf({ cpu: 'normal', score: 3, cpuScore: 3, correct: 3 }).draw).toBe(true);
        expect(outcomeOf({ cpu: 'none', score: 0, cpuScore: 0, correct: 3 }).draw).toBe(false);
    });
});
