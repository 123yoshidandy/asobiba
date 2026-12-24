// 線の決まり・星・操作の受け付け・壊れた保存
import { describe, it, expect } from 'vitest';
import {
    stageData, strokeProblem, starsFor, createGame, applyCommand, step, restore, lengthOf, normalizeStage, outcomeOf,
    MAX_STROKES, MAX_POINTS, W
} from '../public/js/game.js';

const LINE = [[10, 300], [90, 320]];

describe('描ける線', () => {
    it('盤の外・小数・点が多すぎる・短すぎる線は使えない', () => {
        const problem = points => strokeProblem('easy', 0, points);
        expect(problem(LINE)).toBeNull();
        expect(problem([[10, 300]])).toBeTruthy();
        expect(problem([[10, 300], [W + 1, 300]])).toBeTruthy();
        expect(problem([[10.5, 300], [90, 320]])).toBeTruthy();
        expect(problem(Array.from({ length: MAX_POINTS + 1 }, (_, i) => [i, 300]))).toBeTruthy();
        expect(problem([[10, 300], [12, 300]])).toBeTruthy();
    });

    it('旗の輪の上には描けず、本数には上限がある', () => {
        const [x, y] = stageData('easy', 0).goal;
        expect(strokeProblem('easy', 0, [[x - 30, y], [x + 30, y]])).toBeTruthy();
        const state = createGame({ level: 'easy', stage: 0 });
        for (let i = 0; i < MAX_STROKES; i++) expect(applyCommand(state, { type: 'stroke', points: LINE })).toBe(true);
        expect(applyCommand(state, { type: 'stroke', points: LINE })).toBe(false);
    });
});

describe('操作と星', () => {
    it('落としている間は描けず、止めると描くところへ戻る', () => {
        const state = createGame({ level: 'easy', stage: 0 });
        expect(applyCommand(state, { type: 'stop' })).toBe(false);
        expect(applyCommand(state, { type: 'undo' })).toBe(false);
        expect(applyCommand(state, { type: 'clear' })).toBe(false);
        expect(applyCommand(state, { type: 'drop' })).toBe(true);
        expect(applyCommand(state, { type: 'drop' })).toBe(false);
        expect(applyCommand(state, { type: 'stroke', points: LINE })).toBe(false);
        step(state);
        expect(applyCommand(state, { type: 'stop' })).toBe(true);
        expect(state.phase).toBe('draw');
        expect(state.tick).toBe(0);
        expect(outcomeOf(state)).toEqual({ won: false, score: 0 });
    });

    it('線が短いほど星が多い', () => {
        const { par3, par2 } = stageData('normal', 0);
        expect([par3, par3 + 1, par2, par2 + 1].map(length => starsFor('normal', 0, length))).toEqual([3, 2, 2, 1]);
        expect(lengthOf([[[0, 0], [30, 40]], [[0, 0], [0, 10]]])).toBe(60);
    });

    it('壊れた保存は読まず、落としている途中の保存は描くところへ戻す', () => {
        const state = createGame({ level: 'easy', stage: 0 });
        applyCommand(state, { type: 'stroke', points: LINE });
        applyCommand(state, { type: 'drop' });
        const saved = JSON.parse(JSON.stringify(state));
        expect(restore(saved).phase).toBe('draw');
        expect(restore({ ...saved, strokes: [[[0, 0]]] })).toBeNull();
        expect(restore({ ...saved, level: 'x' })).toBeNull();
        expect(restore({ ...saved, phase: 'clear' })).toBeNull();
        expect(normalizeStage('easy', 99)).toBe(0);
    });
});
