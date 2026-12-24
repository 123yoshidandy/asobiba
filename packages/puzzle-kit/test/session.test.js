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
    it('置いた物の一覧は、別の所に手を入れても残る', () => {
        const sets = S.setKeys({ rects: [] });
        expect(sets).toEqual(['rects']);
        expect(S.setKeys({ moves: [], cells: [0] })).toEqual([]);
        const rects = (...list) => ({ rects: list });
        const [hinted, other, clash] = [[0, 0, 0, 1], [2, 2, 2, 3], [0, 1, 1, 1]];
        expect(S.hintProgress(rects(), rects(hinted), rects(other), sets)).toBe('open');
        expect(S.hintProgress(rects(), rects(hinted), rects(hinted, other), sets)).toBe('done');
        expect(S.hintProgress(rects(), rects(hinted), rects(clash), sets)).toBe('broken');
        expect(S.hintProgress({ edges: [1, 5] }, { edges: [5] }, { edges: [1, 7] }, ['edges'])).toBe('open');
        expect(S.hintProgress({ edges: [1, 5] }, { edges: [5] }, { edges: [5, 7] }, ['edges'])).toBe('done');
    });
    it('食い違う手と、盤面を変えない手は broken', () => {
        expect(S.hintProgress(before, target, { cells: [2, 0, 0] })).toBe('broken');
        expect(S.hintProgress(before, before, before)).toBe('broken');
    });
});

describe('hintProgress：線を分けてなぞる', () => {
    const paths = (...lines) => ({ paths: lines });
    const before = paths([], []);
    const target = paths([0, 1, 2, 3], []);

    it('目標の先頭部分まで引いた状態は、途中（逆の端からでも）', () => {
        expect(S.hintProgress(before, target, paths([0, 1], []))).toBe('open');
        expect(S.hintProgress(before, target, paths([3, 2], []))).toBe('open');
        expect(S.hintProgress(before, target, paths([0, 1, 2, 3], []))).toBe('done');
        expect(S.hintProgress(before, target, paths([3, 2, 1, 0], []))).toBe('done');
    });

    it('ちがう向きに引いたら、食い違い', () => {
        expect(S.hintProgress(before, target, paths([0, 5], []))).toBe('broken');
        expect(S.hintProgress(before, target, paths([1, 2], []))).toBe('broken');
    });

    it('切られる線が少しずつ短くなる間は、途中', () => {
        const a = paths([], [4, 5, 2]);
        const b = paths([0, 1, 2, 3], [4, 5]);
        expect(S.hintProgress(a, b, paths([0, 1], [4, 5, 2]))).toBe('open');
        expect(S.hintProgress(a, b, paths([0, 1, 2], [4, 5]))).toBe('open');
        expect(S.hintProgress(a, b, paths([0, 1, 2, 3], [4, 5]))).toBe('done');
    });
});

describe('hintProgress：2回押しで入れる手', () => {
    const marks = (...values) => ({ marks: values });

    it('1回目の値は途中。入れ終われば done', () => {
        const before = marks(0, 0);
        const target = marks(2, 0); // 点（0 → 星 → 点）
        expect(S.hintProgress(before, target, marks(1, 0), [], before)).toBe('open');
        expect(S.hintProgress(before, target, marks(2, 0), [], marks(1, 0))).toBe('done');
        expect(S.hintProgress(marks(1, 0), marks(0, 0), marks(2, 0), [], marks(1, 0))).toBe('open'); // 星を外す（星 → 点 → 空き）
    });

    it('途中の値のまま、ほかのマスに手を入れたら食い違い', () => {
        expect(S.hintProgress(marks(0, 0), marks(2, 0), marks(1, 1), [], marks(1, 0))).toBe('broken');
    });

    it('1回で入る手をまちがえたら食い違い。盤面の前後を渡さない種類も食い違い', () => {
        expect(S.hintProgress(marks(0), marks(1), marks(2), [], marks(0))).toBe('broken');
        expect(S.hintProgress(marks(0), marks(2), marks(1))).toBe('broken');
    });
});
