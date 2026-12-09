import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, cloneGame, replay, undo, legalCommands, isStuck, isExposed, isAdjacent, takeError, takableSlots,
    coveredBy, slotPlace, slotRow, topCard, mixSeed, seedFromText, SLOTS, ROW_SIZES, APEX_BONUS, STOCK_BONUS
} from '../public/js/game.js';
import { makeGame, bottomRow, c } from './helpers.js';

describe('配る', () => {
    it('28枚の場札・台札1枚・山札23枚で、52枚がそろう', () => {
        const game = createGame({ seed: 7 });
        expect(game.tableau).toHaveLength(SLOTS);
        expect(game.foundation).toHaveLength(1);
        expect(game.stock).toHaveLength(23);
        expect(new Set([...game.tableau, ...game.foundation, ...game.stock]).size).toBe(52);
        expect(ROW_SIZES).toEqual([3, 6, 9, 10]);
    });

    it('同じシードは同じ配り、違うシードは違う配り', () => {
        expect(createGame({ seed: 5 })).toEqual(createGame({ seed: 5 }));
        expect(createGame({ seed: 5 }).tableau).not.toEqual(createGame({ seed: 6 }).tableau);
        expect(mixSeed(1, 0)).not.toBe(mixSeed(1, 1));
        expect(seedFromText('a')).not.toBe(seedFromText('b'));
    });
});

describe('山の形', () => {
    it('段ごとの枚数と、重なりの関係（下の2枚が隠す）', () => {
        expect([0, 3, 9, 18].map(slotRow)).toEqual([0, 1, 2, 3]);
        expect(slotRow(27)).toBe(3);
        expect(coveredBy(0)).toEqual([3, 4]);
        expect(coveredBy(1)).toEqual([5, 6]);
        expect(coveredBy(3)).toEqual([9, 10]);
        expect(coveredBy(4)).toEqual([10, 11]);
        expect(coveredBy(9)).toEqual([18, 19]);
        expect(coveredBy(17)).toEqual([26, 27]);
        expect(coveredBy(20)).toEqual([]);
    });

    it('どの札も、隠している2枚は、ちょうど下の段の左下と右下（横に半分ずれる）にある', () => {
        for (let i = 0; i < 18; i++) {
            const { row, x } = slotPlace(i);
            const [left, right] = coveredBy(i).map(slotPlace);
            expect(left.row).toBe(row + 1);
            expect(right.row).toBe(row + 1);
            expect(left.x).toBe(x - 0.5);
            expect(right.x).toBe(x + 0.5);
        }
    });

    it('最下段は 0〜9 に並び、山の頂点は 1.5・4.5・7.5 にある', () => {
        expect(Array.from({ length: 10 }, (_, k) => slotPlace(18 + k).x)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        expect([0, 1, 2].map(i => slotPlace(i).x)).toEqual([1.5, 4.5, 7.5]);
    });

    it('隣の山とは、最下段の2枚（3番目と6番目）を共有する', () => {
        const covering = (j) => Array.from({ length: 18 }, (_, i) => i).filter(i => coveredBy(i).includes(j));
        expect(covering(21)).toHaveLength(2);
        expect(covering(24)).toHaveLength(2);
        expect(covering(18)).toHaveLength(1);
    });
});

describe('取れる札', () => {
    it('数が1つ違う札は続く。A と K もつながる', () => {
        expect(isAdjacent(c('S5'), c('H6'))).toBe(true);
        expect(isAdjacent(c('S5'), c('H4'))).toBe(true);
        expect(isAdjacent(c('S5'), c('H7'))).toBe(false);
        expect(isAdjacent(c('S5'), c('H5'))).toBe(false);
        expect(isAdjacent(c('SA'), c('HK'))).toBe(true);
        expect(isAdjacent(c('SK'), c('HA'))).toBe(true);
        expect(isAdjacent(c('SA'), c('H2'))).toBe(true);
        expect(isAdjacent(c('SQ'), c('H2'))).toBe(false);
    });

    it('台札と続く、何にも隠れていない札だけ取れる', () => {
        const game = makeGame({ tableau: 'H8 C2 D9 S3 H5', foundation: 'S7' });
        // 0 番は 3・4 番に隠されている（どちらもある）
        expect(isExposed(game, 0)).toBe(false);
        expect(takeError(game, 0)).toBe('下に札が重なっています');
        // 18 番以降は何にも隠れない
        const bottom = bottomRow('H8 C2 D6 S9', { foundation: 'S7' });
        expect(takableSlots(bottom)).toEqual([18, 20]);
        expect(takeError(bottom, 19)).toBe('台札と続く数ではありません');
        expect(takeError(bottom, 0)).toBe('その札はありません');
        expect(takeError(bottom, 99)).toBe('その札はありません');
    });

    it('下の2枚を取ると、上の札が取れるようになる', () => {
        const covered = makeGame({ tableau: `${'- '.repeat(9)}H6 ${'- '.repeat(8)}S5 D4`, foundation: 'S7' });
        expect(isExposed(covered, 9)).toBe(false);
        expect(applyCommand(covered, { type: 'take', index: 18 }).ok).toBe(false); // S5 は S7 と続かない
        const open = makeGame({ tableau: `${'- '.repeat(9)}H6 ${'- '.repeat(8)}S5 D4`, foundation: 'S6' });
        expect(applyCommand(open, { type: 'take', index: 18 }).ok).toBe(true);
        expect(isExposed(open, 9)).toBe(false); // 19 番がまだ残っている
        expect(applyCommand(open, { type: 'take', index: 19 }).ok).toBe(true);
        expect(isExposed(open, 9)).toBe(true);
    });

    it('取ると、その札が台札の一番上になる', () => {
        const game = bottomRow('H8 D6', { foundation: 'S7' });
        expect(applyCommand(game, { type: 'take', index: 18 }).ok).toBe(true);
        expect(topCard(game)).toBe(c('H8'));
        expect(game.tableau[18]).toBe(-1);
        expect(takableSlots(game)).toEqual([]);
    });
});

describe('山札', () => {
    it('めくると、どんな札でも台札の一番上になる', () => {
        const game = bottomRow('H2', { foundation: 'S7', stock: 'D9 C3' });
        const result = applyCommand(game, { type: 'draw' });
        expect(result.ok).toBe(true);
        expect(topCard(game)).toBe(c('C3'));
        expect(game.stock).toEqual([c('D9')]);
        expect(takableSlots(game)).toEqual([18]);
    });

    it('山札がなくなると、めくれない（めくり直しはない）', () => {
        const game = bottomRow('H2', { stock: 'D9' });
        expect(applyCommand(game, { type: 'draw' }).ok).toBe(true);
        expect(applyCommand(game, { type: 'draw' }).ok).toBe(false);
    });
});

describe('点', () => {
    it('取るたびに連続の数が増え、その数の点が入る。めくると連続は 0 に戻る', () => {
        const game = bottomRow('H6 D7 C8 C2', { foundation: 'S5', stock: 'D3 C9' });
        const events = (command) => applyCommand(game, command).events[0];
        expect(events({ type: 'take', index: 18 })).toMatchObject({ type: 'take', points: 1, streak: 1 }); // 5→6
        expect(events({ type: 'take', index: 19 })).toMatchObject({ points: 2 }); // 6→7
        expect(events({ type: 'take', index: 20 })).toMatchObject({ points: 3 }); // 7→8
        expect(game.score).toBe(6);
        expect(game.streak).toBe(3);
        applyCommand(game, { type: 'draw' });
        expect(game.streak).toBe(0);
        expect(game.bestStreak).toBe(3);
        expect(game.score).toBe(6);
    });

    it('頂点を取ると、1つ目 15・2つ目 30・3つ目 30 のボーナスが入る', () => {
        expect(APEX_BONUS).toEqual([15, 30, 30]);
        const game = makeGame({ tableau: 'H6 D7 C8 ', foundation: 'S5' });
        // 0〜2 番は頂点。隠している 3〜8 番がないので、取れる
        const peak = (command) => applyCommand(game, command).events.find(event => event.type === 'peak');
        expect(peak({ type: 'take', index: 0 })).toEqual({ type: 'peak', index: 0, bonus: 15 }); // 5→6
        expect(peak({ type: 'take', index: 1 })).toEqual({ type: 'peak', index: 1, bonus: 30 }); // 6→7
        expect(game.score).toBe(1 + 15 + 2 + 30);
        expect(game.peaks).toBe(2);
    });

    it('上がると、残った山札1枚につき 10 点が入る', () => {
        const game = bottomRow('H6', { foundation: 'S5', stock: 'D9 C3 H2' });
        const result = applyCommand(game, { type: 'take', index: 18 });
        expect(result.events.at(-1)).toEqual({ type: 'win', bonus: 3 * STOCK_BONUS });
        expect(game.won).toBe(true);
        expect(game.score).toBe(1 + 30);
        expect(legalCommands(game)).toEqual([]);
        expect(applyCommand(game, { type: 'draw' }).ok).toBe(false);
    });
});

describe('行き詰まり・元に戻す', () => {
    it('取れる札も山札もなければ行き詰まり', () => {
        expect(isStuck(bottomRow('H2', { foundation: 'S7' }))).toBe(true);
        expect(isStuck(bottomRow('H2', { foundation: 'S7', stock: 'D3' }))).toBe(false);
        expect(isStuck(bottomRow('H6', { foundation: 'S7' }))).toBe(false);
    });

    it('操作の一覧は、取れる札（番号順）とめくる', () => {
        const game = bottomRow('H8 C2 D6', { foundation: 'S7', stock: 'D9' });
        expect(legalCommands(game)).toEqual([{ type: 'take', index: 18 }, { type: 'take', index: 20 }, { type: 'draw' }]);
    });

    it('正しくない操作は、局面を変えずに断る', () => {
        const game = bottomRow('H2', { foundation: 'S7' });
        const copy = cloneGame(game);
        expect(applyCommand(game, { type: 'take', index: 18 }).ok).toBe(false);
        expect(applyCommand(game, { type: 'jump' }).ok).toBe(false);
        expect(game).toEqual(copy);
    });

    it('元に戻すと、最後の操作を除いた局面になる', () => {
        const game = createGame({ seed: 11 });
        expect(undo(game)).toBe(null);
        applyCommand(game, { type: 'draw' });
        applyCommand(game, { type: 'draw' });
        const before = undo(game);
        expect(before.commands).toHaveLength(1);
        expect(before.stock).toHaveLength(22);
        expect(undo(before).commands).toEqual([]);
        expect(undo(undo(before))).toBe(null);
    });

    it('replay は、操作の列から同じ局面を作る', () => {
        const game = createGame({ seed: 3 });
        for (let i = 0; i < 6; i++) applyCommand(game, legalCommands(game)[0]);
        expect(replay({ seed: 3, commands: game.commands })).toEqual(game);
    });
});
