import { describe, it, expect } from 'vitest';
import { applyCommand, createGame, restore, toSave, MODES, LEVELS } from '../public/js/game.js';
import { normalizeStats, recordSolve, recordText } from '../public/js/stats.js';
import { keyChar } from '../public/js/kana.js';
import { solve } from './helpers.js';

const openCell = (state) => state.puzzle.cells.findIndex((c) => c);
const wrongFor = (ch) => (ch === 'あ' ? 'い' : 'あ');

describe('操作', () => {
    it.each(MODES.flatMap((mode) => LEVELS.map((level) => [mode, level])))('%s・%s：答えを入れると解き終わる', (mode, level) => {
        const state = solve(createGame({ mode, level, seed: 3 }));
        expect(state.done).toBe(true);
        expect(applyCommand(state, { type: 'hint', cell: 0 })).toBe(false);
    });

    it('確かめ・待った・ヒント', () => {
        const state = createGame({ mode: 'cross', seed: 5 });
        const cell = openCell(state);
        const answer = state.puzzle.cells[cell];
        expect(applyCommand(state, { type: 'put', cell, ch: 'A' })).toBe(false);
        expect(applyCommand(state, { type: 'put', cell, ch: wrongFor(answer) })).toBe(true);
        applyCommand(state, { type: 'check' });
        expect(state.marks).toEqual([cell]);
        expect(applyCommand(state, { type: 'undo' })).toBe(true);
        expect(state.values[cell]).toBe('');
        expect(state.marks).toEqual([]);
        expect(applyCommand(state, { type: 'hint', cell })).toBe(true);
        expect(state.values[cell]).toBe(answer);
        expect(applyCommand(state, { type: 'put', cell, ch: '' })).toBe(false);
        expect(applyCommand(state, { type: 'undo' })).toBe(false);
    });

    it('言葉探しは、逆向きになぞっても見つかる', () => {
        const state = createGame({ mode: 'search', seed: 5 });
        const { from, to } = state.puzzle.words[0];
        expect(applyCommand(state, { type: 'find', from: to, to: from })).toBe(true);
        expect(applyCommand(state, { type: 'find', from, to })).toBe(false);
    });

    it('五十音の切り替え', () => {
        expect(keyChar('つ', '小')).toBe('っ');
        expect(keyChar('は', '゜')).toBe('ぱ');
        expect(keyChar('な', '゛')).toBeNull();
    });
});

describe('保存と記録', () => {
    it('途中の状態を読み戻せる。壊れた保存・解き終わった保存は読まない', () => {
        const state = createGame({ mode: 'cross', level: 'hard', seed: 9 });
        expect(restore(toSave(state))).toBeNull();
        applyCommand(state, { type: 'hint', cell: openCell(state) });
        state.seconds = 42;
        expect(restore(JSON.parse(JSON.stringify(toSave(state))))).toEqual(state);
        // 局の目印（成績の id）は、保存から戻しても変わらない
        expect(restore(toSave({ ...state, startedAt: 123 })).startedAt).toBe(123);
        expect(restore(null)).toBeNull();
        expect(restore({ ...toSave(state), mode: 'x' })).toBeNull();
        expect(restore({ ...toSave(state), puzzle: { size: 10 } })).toBeNull();
        expect(restore(toSave(solve(state)))).toBeNull();
    });

    it('解いた数と、ヒントなしの最短時間', () => {
        const stats = normalizeStats(null);
        expect(recordText(stats, 'cross', 'easy')).toBe('まだ記録がありません');
        const done = { mode: 'cross', level: 'easy', seconds: 90, hints: 1 };
        expect(recordSolve(stats, done).best).toBe(false);
        expect(recordSolve(stats, { ...done, hints: 0, seconds: 75 }).best).toBe(true);
        expect(recordText(stats, 'cross', 'easy')).toBe('解いた数 2・最短 1:15');
    });
});
