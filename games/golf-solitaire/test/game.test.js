import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, cloneGame, replay, undo, legalCommands, isStuck, isFinished, isAdjacent, takeError, takableColumns,
    topCard, remainingCount, removedCount, mixSeed, seedFromText, COLUMNS, COLUMN_SIZE, TABLEAU_SIZE, HOLES, ROUND_PAR
} from '../public/js/game.js';
import { makeGame, c } from './helpers.js';

describe('配る', () => {
    it('7列×5枚の35枚・捨て札1枚・山札16枚で、52枚がそろう', () => {
        const game = createGame({ seed: 7 });
        expect(game.columns).toHaveLength(COLUMNS);
        expect(game.columns.every(column => column.length === COLUMN_SIZE)).toBe(true);
        expect(TABLEAU_SIZE).toBe(35);
        expect(game.waste).toHaveLength(1);
        expect(game.stock).toHaveLength(16);
        expect(new Set([...game.columns.flat(), ...game.waste, ...game.stock]).size).toBe(52);
        expect(remainingCount(game)).toBe(35);
        expect(HOLES).toBe(9);
        expect(ROUND_PAR).toBe(27);
    });

    it('同じシードは同じ配り、違うシードは違う配り', () => {
        expect(createGame({ seed: 5 })).toEqual(createGame({ seed: 5 }));
        expect(createGame({ seed: 5 }).columns).not.toEqual(createGame({ seed: 6 }).columns);
        expect(mixSeed(1, 0)).not.toBe(mixSeed(1, 1));
        expect(seedFromText('a')).not.toBe(seedFromText('b'));
    });

    it('A と K をつなぐ設定は、配りを変えない（既定はつながない）', () => {
        expect(createGame({ seed: 5 }).wrap).toBe(false);
        expect(createGame({ seed: 5, wrap: true }).wrap).toBe(true);
        expect(createGame({ seed: 5, wrap: true }).columns).toEqual(createGame({ seed: 5 }).columns);
    });
});

describe('取れる札', () => {
    it('数が1つ違う札は続く。既定では A と K はつながらない', () => {
        expect(isAdjacent(c('S5'), c('H6'))).toBe(true);
        expect(isAdjacent(c('S5'), c('H4'))).toBe(true);
        expect(isAdjacent(c('S5'), c('H7'))).toBe(false);
        expect(isAdjacent(c('S5'), c('H5'))).toBe(false);
        expect(isAdjacent(c('SA'), c('H2'))).toBe(true);
        expect(isAdjacent(c('SA'), c('HK'))).toBe(false);
        expect(isAdjacent(c('SK'), c('HQ'))).toBe(true);
        expect(isAdjacent(c('SK'), c('HA'))).toBe(false);
    });

    it('設定を入れると、A と K もつながる', () => {
        expect(isAdjacent(c('SA'), c('HK'), true)).toBe(true);
        expect(isAdjacent(c('SK'), c('HA'), true)).toBe(true);
        expect(isAdjacent(c('SQ'), c('H2'), true)).toBe(false);
        expect(takeError(makeGame({ columns: 'HK', waste: 'SA' }), 0)).toBe('捨て札と続く数ではありません');
        expect(takeError(makeGame({ columns: 'HK', waste: 'SA', wrap: true }), 0)).toBe(null);
    });

    it('取れるのは、各列の一番下の札だけで、捨て札と続く数のもの', () => {
        // 0 列は H3（奥）と H9（一番下）。奥の H3 は、捨て札と続く数でも取れない
        const game = makeGame({ columns: 'H3 H9 | C2 D6 | D9 | | S3', waste: 'S7' });
        expect(takableColumns(game)).toEqual([1]);
        expect(takeError(game, 0)).toBe('捨て札と続く数ではありません');
        expect(takeError(game, 3)).toBe('その列に札がありません');
        expect(takeError(game, 99)).toBe('その列に札がありません');
        expect(takeError(game, -1)).toBe('その列に札がありません');
    });

    it('取ると、その札が新しい捨て札になる', () => {
        const game = makeGame({ columns: 'H3 H8 | C2 D6', waste: 'S7' });
        const result = applyCommand(game, { type: 'take', col: 1 });
        expect(result.ok).toBe(true);
        expect(result.events).toEqual([{ type: 'take', card: c('D6'), col: 1, left: 3 }]);
        expect(topCard(game)).toBe(c('D6'));
        expect(game.columns[1]).toEqual([c('C2')]);
        expect(game.commands).toEqual([{ type: 'take', col: 1 }]);
        expect(removedCount(game)).toBe(35 - 3);
    });

    it('続かない札は取れず、局面は変わらない', () => {
        const game = makeGame({ columns: 'H3 H8', waste: 'S5' });
        const copy = cloneGame(game);
        expect(applyCommand(game, { type: 'take', col: 0 })).toEqual({ ok: false, error: '捨て札と続く数ではありません' });
        expect(game).toEqual(copy);
    });
});

describe('山札', () => {
    it('めくると、捨て札の上に重なる（どの数でもよい）', () => {
        const game = makeGame({ columns: 'H3', waste: 'S7', stock: 'C2 D9' });
        const result = applyCommand(game, { type: 'draw' });
        expect(result).toEqual({ ok: true, events: [{ type: 'draw', card: c('D9') }] });
        expect(topCard(game)).toBe(c('D9'));
        expect(game.stock).toEqual([c('C2')]);
        expect(game.commands).toEqual([{ type: 'draw' }]);
    });

    it('山札がなくなれば、めくれない（めくり直しはない）', () => {
        const game = makeGame({ columns: 'H3', waste: 'S7', stock: 'C2' });
        expect(applyCommand(game, { type: 'draw' }).ok).toBe(true);
        expect(applyCommand(game, { type: 'draw' })).toEqual({ ok: false, error: 'めくる札がありません' });
        expect(game.waste).toHaveLength(2);
    });
});

describe('点・上がり・行き詰まり', () => {
    it('点は、残った場札の枚数', () => {
        const game = createGame({ seed: 3 });
        expect(remainingCount(game)).toBe(35);
        applyCommand(game, { type: 'draw' });
        expect(remainingCount(game)).toBe(35);
    });

    it('全部取ると上がり（残り 0 枚）。そのあとは何もできない', () => {
        const game = makeGame({ columns: 'H6 | D7', waste: 'S5', stock: 'C9' });
        expect(applyCommand(game, { type: 'take', col: 0 }).events.map(e => e.type)).toEqual(['take']);
        const result = applyCommand(game, { type: 'take', col: 1 });
        expect(result.events.map(e => e.type)).toEqual(['take', 'win']);
        expect(game.won).toBe(true);
        expect(remainingCount(game)).toBe(0);
        expect(legalCommands(game)).toEqual([]);
        expect(applyCommand(game, { type: 'draw' }).ok).toBe(false);
        expect(isFinished(game)).toBe(true);
        expect(isStuck(game)).toBe(false);
    });

    it('取れる札も山札もなければ行き詰まり', () => {
        expect(isStuck(makeGame({ columns: 'H2', waste: 'S7' }))).toBe(true);
        expect(isStuck(makeGame({ columns: 'H2', waste: 'S7', stock: 'D3' }))).toBe(false);
        expect(isStuck(makeGame({ columns: 'H6', waste: 'S7' }))).toBe(false);
        expect(isFinished(makeGame({ columns: 'H2', waste: 'S7' }))).toBe(true);
    });

    it('操作の一覧は、取れる列（番号順）とめくる', () => {
        const game = makeGame({ columns: 'H8 | C2 | D6', waste: 'S7', stock: 'D9' });
        expect(legalCommands(game)).toEqual([{ type: 'take', col: 0 }, { type: 'take', col: 2 }, { type: 'draw' }]);
    });

    it('正しくない操作は、局面を変えずに断る', () => {
        const game = makeGame({ columns: 'H2', waste: 'S7' });
        const copy = cloneGame(game);
        expect(applyCommand(game, { type: 'take', col: 0 }).ok).toBe(false);
        expect(applyCommand(game, { type: 'jump' }).ok).toBe(false);
        expect(applyCommand(game, null).ok).toBe(false);
        expect(game).toEqual(copy);
    });
});

describe('元に戻す', () => {
    it('最後の操作を除いた局面になる', () => {
        const game = createGame({ seed: 11 });
        expect(undo(game)).toBe(null);
        applyCommand(game, { type: 'draw' });
        applyCommand(game, { type: 'draw' });
        const before = undo(game);
        expect(before.commands).toHaveLength(1);
        expect(before.stock).toHaveLength(15);
        expect(undo(before).commands).toEqual([]);
        expect(undo(undo(before))).toBe(null);
    });

    it('A と K の設定も引き継ぐ', () => {
        const game = createGame({ seed: 11, wrap: true });
        applyCommand(game, { type: 'draw' });
        expect(undo(game).wrap).toBe(true);
    });

    it('replay は、操作の列から同じ局面を作る', () => {
        const game = createGame({ seed: 3 });
        for (let i = 0; i < 6; i++) applyCommand(game, legalCommands(game)[0]);
        expect(replay({ seed: 3, commands: game.commands })).toEqual(game);
    });
});
