import { describe, it, expect } from 'vitest';
import {
    BOARDS, BOARD_IDS, GOAL_RULES, TICKET_CHOICES, normalizeBoard, normalizeGoalRule, normalizeTickets, validateBoard,
    landing, previewMove, gridPos, effectAt
} from '../public/js/boards.js';

describe('盤のデータ', () => {
    it('2つの盤が、整合性の検査を通る（入り口の重なり・上がらないはしご・落ちないヘビ・効果が続くことがない）', () => {
        expect(BOARD_IDS).toEqual(['classic', 'small']);
        BOARD_IDS.forEach(id => expect(validateBoard(BOARDS[id]), id).toEqual([]));
    });

    it('検査は、おかしな盤を見つける', () => {
        const base = BOARDS.small;
        expect(validateBoard({ ...base, ladders: { 3: 2 } }).join()).toContain('上がらない');
        expect(validateBoard({ ...base, snakes: { 17: 30 } }).join()).toContain('下がらない');
        expect(validateBoard({ ...base, ladders: { 3: 19 }, snakes: { 19: 4 } }).join()).toContain('続いてしまう');
        expect(validateBoard({ ...base, ladders: { 3: 64 } }).join()).toContain('ゴールに直接');
        expect(validateBoard({ ...base, goal: 60 }).join()).toContain('合わない');
    });

    it('知らない設定は既定に読み替える', () => {
        expect(normalizeBoard('zzz')).toBe('classic');
        expect(normalizeBoard('small')).toBe('small');
        expect(normalizeGoalRule('zzz')).toBe('exact');
        GOAL_RULES.forEach(rule => expect(normalizeGoalRule(rule)).toBe(rule));
        expect(TICKET_CHOICES).toEqual([0, 1, 2]);
        expect([0, 1, 2, 3, '2', null, undefined].map(normalizeTickets)).toEqual([0, 1, 2, 2, 2, 2, 2]);
    });

    it('マスの並び：1は左下、行ごとに折り返し、ゴールは左上。0は盤の外', () => {
        const b = BOARDS.classic;
        expect(gridPos(b, 1)).toMatchObject({ col: 0, row: 9 });
        expect(gridPos(b, 10)).toMatchObject({ col: 9, row: 9 });
        expect(gridPos(b, 11)).toMatchObject({ col: 9, row: 8 });
        expect(gridPos(b, 20)).toMatchObject({ col: 0, row: 8 });
        expect(gridPos(b, 100)).toMatchObject({ col: 0, row: 0 });
        expect(gridPos(b, 0).start).toBe(true);
    });
});

describe('進む先', () => {
    const b = BOARDS.small;

    it('ふつうに歩く。ゴールにちょうど着けば goal', () => {
        expect(landing(b, 10, 4, 'exact')).toMatchObject({ to: 14, kind: 'walk', path: [11, 12, 13, 14] });
        expect(landing(b, 60, 4, 'exact')).toMatchObject({ to: 64, kind: 'goal' });
    });

    it('ゴールを越える目：ちょうど=動けない・戻る=越えた分だけ戻る・越えてOK=ゴール', () => {
        expect(landing(b, 62, 5, 'exact')).toMatchObject({ to: 62, kind: 'blocked', path: [] });
        const bounce = landing(b, 62, 5, 'bounce');
        expect(bounce).toMatchObject({ to: 61, kind: 'bounce' });
        expect(bounce.path).toEqual([63, 64, 63, 62, 61]);
        expect(landing(b, 62, 5, 'free')).toMatchObject({ to: 64, kind: 'goal', path: [63, 64] });
    });

    it('はしごの下・ヘビの頭に止まると動く。上がった先・落ちた先の効果は起きない', () => {
        expect(effectAt(b, 3)).toEqual({ type: 'ladder', to: 19 });
        expect(effectAt(b, 17)).toEqual({ type: 'snake', to: 4 });
        expect(effectAt(b, 5)).toBe(null);
        expect(previewMove(b, 1, 2, 'exact')).toMatchObject({ landed: 3, to: 19, jump: { kind: 'ladder', from: 3, to: 19 } });
        expect(previewMove(b, 10, 7, 'exact')).toMatchObject({ landed: 17, to: 4, jump: { kind: 'snake', from: 17, to: 4 } });
        expect(previewMove(b, 1, 1, 'exact')).toMatchObject({ landed: 2, to: 2, jump: null });
        // 行き先の先に、さらに入り口があっても続かない（検査が通る盤ではそもそもない）
        BOARD_IDS.forEach(id => {
            const board = BOARDS[id];
            const exits = [...Object.values(board.ladders), ...Object.values(board.snakes)];
            exits.forEach(to => expect(effectAt(board, to), `${id}:${to}`).toBe(null));
        });
    });
});
