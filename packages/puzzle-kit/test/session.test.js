// 盤面の操作（待った・やり直し・目印）が、記録から同じ局面になること
import { describe, expect, it, vi } from 'vitest';

vi.mock('../client/js/puzzles/registry.js', () => {
    const type = {
        initialState: () => ({ v: 0 }),
        applyInput: (puzzle, state, input) => (input.value === state.v ? state : { v: input.value }),
        check: (puzzle, state) => ({ solved: state.v === 9, errors: [] }),
        hint: () => null
    };
    return { getType: () => type };
});
vi.mock('../client/js/puzzle-set.js', () => ({ buildPuzzle: (entry) => ({ ...entry, puzzle: {} }) }));

const S = await import('../client/js/session.js');

const setup = { mode: 'free', plan: [{ type: 'fake', difficulty: 'easy', seed: 1 }] };
const input = (value) => ({ type: 'input', input: { value } });

function play(commands) {
    const session = S.createSession(setup);
    const values = commands.map((command, i) => {
        const result = S.applyCommand(session, { ...command, t: i });
        return result.ok ? session.states[0].v : null;
    });
    return { session, values };
}

describe('やり直し', () => {
    it('待ったで戻した手を進める。新しい手を打つと、やり直せなくなる', () => {
        const { values } = play([input(1), input(2), { type: 'undo' }, { type: 'redo' }, { type: 'undo' }, input(3), { type: 'redo' }]);
        expect(values).toEqual([1, 2, 1, 2, 1, 3, null]);
    });
});

describe('目印', () => {
    it('目印まで一度に戻り、戻したことは待ったで取り消せる', () => {
        const { session, values } = play([input(1), { type: 'mark' }, { type: 'rewind' }, input(2), input(3), { type: 'rewind' }, { type: 'undo' }]);
        expect(values).toEqual([1, 1, null, 2, 3, 1, 3]);
        expect(session.marks).toEqual([null]);
        expect(S.replay(setup, session.commands).states).toEqual(session.states);
    });

    it('目印を消せる', () => {
        const { values } = play([{ type: 'unmark' }, { type: 'mark' }, { type: 'mark' }, { type: 'unmark' }, { type: 'rewind' }]);
        expect(values).toEqual([null, 0, null, 0, null]);
    });
});

describe('hintProgress', () => {
    const before = { cells: [0, 0, 0] };
    const target = { cells: [1, 1, 0] };
    it('示した手が入りきるまで open、ほかのマスの手は数えない', () => {
        expect(S.hintProgress(before, target, { cells: [1, 0, 0] })).toBe('open');
        expect(S.hintProgress(before, target, { cells: [0, 0, 2] })).toBe('open');
        expect(S.hintProgress(before, target, { cells: [1, 1, 2] })).toBe('done');
    });
    it('食い違う手と、盤面を変えない手は broken', () => {
        expect(S.hintProgress(before, target, { cells: [2, 0, 0] })).toBe('broken');
        expect(S.hintProgress(before, before, before)).toBe('broken');
    });
});
