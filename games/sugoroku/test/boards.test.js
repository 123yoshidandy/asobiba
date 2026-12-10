import { describe, it, expect } from 'vitest';
import { BOARDS, BOARD_IDS, validateBoard, landing, outcomeOf, goalIndex, normalizeBoard, normalizeGoalRule, describeFx, describeOption } from '../public/js/boards.js';
import { expectedTurns } from '../public/js/cpu-player.js';

describe('盤のデータ', () => {
    it('3つの盤があり、どれも整合している（効果はふりだし・ゴールにない、行き先は盤の中、ひとことがある）', () => {
        expect(BOARD_IDS).toEqual(['tokaido', 'sweets', 'space']);
        BOARD_IDS.forEach(id => expect(validateBoard(BOARDS[id]), id).toEqual([]));
    });

    it('東海道は日本橋から三条大橋までの55マス（宿場53）', () => {
        const { cells } = BOARDS.tokaido;
        expect(cells).toHaveLength(55);
        expect(cells[0].name).toBe('日本橋');
        expect(cells[1].name).toBe('品川');
        expect(cells[53].name).toBe('大津');
        expect(cells[54].name).toBe('三条大橋');
    });

    it('選ぶマスは2つの項目を持ち、盤ごとに7つ以上ある。強さで選び方が変わる', () => {
        BOARD_IDS.forEach(id => {
            const choices = BOARDS[id].cells.filter(c => c.fx?.type === 'choice');
            expect(choices.length, id).toBeGreaterThanOrEqual(7);
            choices.forEach(c => expect(c.fx.options).toHaveLength(2));
        });
    });

    it('知らない盤・ゴールの決まりは、既定に読み替える', () => {
        expect(normalizeBoard('zzz')).toBe('tokaido');
        expect(normalizeBoard('space')).toBe('space');
        expect(normalizeGoalRule('zzz')).toBe('bounce');
        expect(normalizeGoalRule('exact')).toBe('exact');
    });

    it('効果の言い方', () => {
        expect(describeFx({ type: 'fwd', by: 3 })).toBe('3マス進む');
        expect(describeFx({ type: 'back', by: -2 })).toBe('2マス戻る');
        expect(describeFx({ type: 'start', to: 0 })).toBe('ふりだしに戻る');
        expect(describeFx({ type: 'warp', to: 9 })).toBe('ワープ');
        expect(describeFx({ type: 'skip', skip: 2 })).toBe('2回休み');
        expect(describeFx({ type: 'again', again: true })).toBe('もう1回振る');
        expect(describeOption({ by: 5, skip: 2 })).toBe('5マス進む・2回休み');
        expect(describeOption({ by: -1, again: true })).toBe('1マス戻る・もう1回振る');
    });
});

describe('サイコロで進む先（landing）', () => {
    const board = BOARDS.sweets;
    const goal = goalIndex(board);

    it('ふつうに進む。ちょうどでゴール', () => {
        expect(landing(board, 3, 4, 'bounce')).toMatchObject({ to: 7, kind: 'walk', path: [4, 5, 6, 7] });
        expect(landing(board, goal - 3, 3, 'bounce')).toMatchObject({ to: goal, kind: 'goal' });
        expect(landing(board, goal - 3, 3, 'exact')).toMatchObject({ to: goal, kind: 'goal' });
    });

    it('余った分は戻る：ゴールを越えた分だけ、ゴールから戻る（通る道も返す）', () => {
        const move = landing(board, goal - 2, 5, 'bounce');
        expect(move.to).toBe(goal - 3);
        expect(move.kind).toBe('bounce');
        expect(move.path).toEqual([goal - 1, goal, goal - 1, goal - 2, goal - 3]);
    });

    it('ちょうどの目で着く：越える目は動かない', () => {
        expect(landing(board, goal - 2, 5, 'exact')).toEqual({ to: goal - 2, path: [], kind: 'blocked' });
    });

    it('効果の結果：進む効果はゴールの1つ手前まで、戻る効果はふりだしまで、ふりだし・ワープは行き先へ', () => {
        expect(outcomeOf(board, goal - 2, { by: 9 }).to).toBe(goal - 1);
        expect(outcomeOf(board, 2, { by: -5 }).to).toBe(0);
        expect(outcomeOf(board, 20, { to: 0 }).to).toBe(0);
        expect(outcomeOf(board, 24, { to: 28 }).to).toBe(28);
        expect(outcomeOf(board, 7, { skip: 2, again: true })).toEqual({ to: 7, skip: 2, again: true });
        expect(outcomeOf(board, 7, undefined)).toEqual({ to: 7, skip: 0, again: false });
    });
});

describe('ゴールまでの手番の期待値', () => {
    it('どの盤・決まりでも有限で、ふりだしから10〜30手番ほどかかる（ゴール直前は、ちょうどの目を待つので数手番）', () => {
        BOARD_IDS.forEach(id => ['bounce', 'exact'].forEach(rule => {
            const T = expectedTurns(id, rule);
            expect(T).toHaveLength(goalIndex(BOARDS[id]));
            expect(T.every(Number.isFinite)).toBe(true);
            expect(T[0]).toBeGreaterThan(8);
            expect(T[0]).toBeLessThan(30);
            expect(T.at(-1)).toBeGreaterThan(3);
            expect(T.at(-1)).toBeLessThan(7);
        }));
    });
});
