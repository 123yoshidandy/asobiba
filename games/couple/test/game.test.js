import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, commandError, legalCommands, isFree, undo, replay, pairCommand, freePairs, fieldCount, currentCard, freeIn, neighborsOf,
    CARDS, CELLS, COLS, ROWS, FIELD_START, rankOf, mixSeed, seedFromText
} from '../public/js/game.js';
import { makeGame, at } from './helpers.js';

describe('配る', () => {
    it('52枚が1枚ずつ、場に FIELD_START 枚・山札に残りが置かれる', () => {
        const game = createGame({ seed: 5 });
        expect(fieldCount(game)).toBe(FIELD_START);
        expect(game.stock.length).toBe(CARDS - FIELD_START);
        const all = [...game.field.filter(card => card !== null), ...game.stock];
        expect(new Set(all).size).toBe(CARDS);
        expect(game.field.length).toBe(CELLS);
        expect(CELLS).toBe(COLS * ROWS);
    });

    it('同じシードからは同じ配置、違うシードからは違う配置', () => {
        expect(createGame({ seed: 7 })).toEqual(createGame({ seed: 7 }));
        expect(createGame({ seed: 7 }).field).not.toEqual(createGame({ seed: 8 }).field);
    });

    it('シードの作り方は決まっている', () => {
        expect(mixSeed(1, 0)).toBe(mixSeed(1, 0));
        expect(mixSeed(1, 0)).not.toBe(mixSeed(1, 1));
        expect(seedFromText('couple-daily-2026-12-09')).toBe(seedFromText('couple-daily-2026-12-09'));
    });
});

describe('空きに接した札', () => {
    it('上下左右のどれかが空きなら取れる。場の端は空きに数えない', () => {
        const game = makeGame({ field: { [at(0, 0)]: 5, [at(0, 1)]: 6, [at(1, 0)]: 7, [at(1, 1)]: 8 } });
        // 左上の4枚：外側は端なので、それぞれ内側の空き（右・下）に接しているかで決まる
        expect(isFree(game, at(0, 0))).toBe(false); // 右も下も札。端は数えない
        expect(isFree(game, at(0, 1))).toBe(true); // 右（0,2）が空き
        expect(isFree(game, at(1, 0))).toBe(true); // 下（2,0）が空き
        expect(isFree(game, at(1, 1))).toBe(true);
        expect(isFree(game, at(3, 3))).toBe(false); // 札がないセル
    });

    it('ななめは数えない', () => {
        const field = {};
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) field[at(r, c)] = 1 + ((r * COLS + c) % 13);
        delete field[at(2, 2)];
        const game = makeGame({ field });
        expect(isFree(game, at(2, 3))).toBe(true);
        expect(isFree(game, at(3, 3))).toBe(false); // ななめだけ空き
    });

    it('小さな盤でも同じ決まりで数える（遊び方の図用）', () => {
        const cells = [1, null, 2, 3, 4, 5];
        expect(freeIn(cells, 0, 3, 2)).toBe(true);
        expect(freeIn(cells, 4, 3, 2)).toBe(true);
        expect(neighborsOf(4, 3, 2).sort()).toEqual([1, 3, 5]);
    });
});

describe('操作', () => {
    it('ペア：同じ数字で、どちらも空きに接していれば取れる', () => {
        const game = makeGame({ field: { [at(1, 1)]: 7, [at(1, 3)]: 7, [at(3, 3)]: 7 }, stock: [2] });
        expect(commandError(game, pairCommand(at(1, 1), at(1, 3)))).toBeNull();
        const result = applyCommand(game, pairCommand(at(1, 3), at(1, 1)));
        expect(result.ok).toBe(true);
        expect(game.field[at(1, 1)]).toBeNull();
        expect(game.field[at(1, 3)]).toBeNull();
        expect(game.commands).toEqual([{ type: 'pair', a: at(1, 1), b: at(1, 3) }]);
    });

    it('ペア：数字が違う・空きに接していない・札がない、は取れない', () => {
        const field = {};
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) field[at(r, c)] = 1 + ((r * COLS + c) % 13);
        delete field[at(0, 0)];
        const game = makeGame({ field, stock: [13] });
        const a = at(0, 1); // 空き（0,0）に接している
        expect(commandError(game, pairCommand(a, at(3, 3)))).toMatch(/同じ数字|空き/);
        expect(commandError(game, pairCommand(at(0, 0), a))).toBe('札がありません');
        const sameRank = [...Array(CELLS).keys()].find(cell => cell !== a && game.field[cell] !== null && rankOf(game.field[cell]) === rankOf(game.field[a]));
        expect(commandError(game, pairCommand(a, sameRank))).toBe('空きに接していない札は取れません');
        expect(commandError(game, { type: 'pair', a: 5, b: 3 })).toBe('場所が正しくありません');
    });

    it('取る：今の札と同じ数字の、空きに接した札を取ると、2枚が消える', () => {
        const game = makeGame({ field: { [at(2, 2)]: 9, [at(2, 3)]: 4 }, stock: [4, 9] });
        expect(currentCard(game)).toBeDefined();
        expect(applyCommand(game, { type: 'take', cell: at(2, 2) }).ok).toBe(true);
        expect(game.field[at(2, 2)]).toBeNull();
        expect(game.stock.length).toBe(1);
        expect(commandError(game, { type: 'take', cell: at(2, 3) })).toBeNull(); // 次の今の札は 4
    });

    it('取る：数字が違えば取れない', () => {
        const game = makeGame({ field: { [at(2, 2)]: 9 }, stock: [4] });
        expect(commandError(game, { type: 'take', cell: at(2, 2) })).toBe('同じ数字ではありません');
    });

    it('置く：今の札は、空きのマスにだけ置ける', () => {
        const game = makeGame({ field: { [at(2, 2)]: 9 }, stock: [4] });
        expect(commandError(game, { type: 'place', cell: at(2, 2) })).toBe('空きではありません');
        expect(commandError(game, { type: 'place', cell: CELLS })).toBe('場所が正しくありません');
        const card = currentCard(game);
        expect(applyCommand(game, { type: 'place', cell: at(0, 0) }).ok).toBe(true);
        expect(game.field[at(0, 0)]).toBe(card);
        expect(game.stock.length).toBe(0);
        expect(commandError(game, { type: 'place', cell: at(0, 1) })).toBe('山札がありません');
    });

    it('知らない操作は断る', () => {
        const game = createGame({ seed: 1 });
        expect(applyCommand(game, { type: 'move' }).ok).toBe(false);
        expect(applyCommand(game, null).ok).toBe(false);
    });
});

describe('上がり', () => {
    it('場も山札も空になると上がり。それ以降は操作できない', () => {
        const game = makeGame({ field: { [at(1, 1)]: 5, [at(1, 2)]: 5 } });
        const result = applyCommand(game, pairCommand(at(1, 1), at(1, 2)));
        expect(result.events.map(e => e.type)).toEqual(['pair', 'win']);
        expect(game.won).toBe(true);
        expect(applyCommand(game, pairCommand(at(1, 1), at(1, 2))).ok).toBe(false);
        expect(legalCommands(game)).toEqual([]);
    });

    it('山札が残っていれば、場が空でも上がりではない', () => {
        const game = makeGame({ field: { [at(1, 1)]: 5, [at(1, 2)]: 5 }, stock: [3] });
        applyCommand(game, pairCommand(at(1, 1), at(1, 2)));
        expect(game.won).toBe(false);
        applyCommand(game, { type: 'place', cell: at(0, 0) });
        expect(game.won).toBe(false);
    });
});

describe('できる操作・元に戻す', () => {
    it('legalCommands は、すべて通る', () => {
        const game = createGame({ seed: 99 });
        const commands = legalCommands(game);
        expect(commands.length).toBeGreaterThan(0);
        for (const command of commands) expect(commandError(game, command)).toBeNull();
    });

    it('取れるペアの一覧は、取れる札どうしだけ', () => {
        const game = createGame({ seed: 12 });
        for (const { a, b } of freePairs(game)) {
            expect(isFree(game, a) && isFree(game, b)).toBe(true);
            expect(rankOf(game.field[a])).toBe(rankOf(game.field[b]));
        }
    });

    it('元に戻すと、最後の操作を除いた局面になる。何手でも戻せる', () => {
        const game = createGame({ seed: 3 });
        const states = [JSON.stringify(game)];
        for (let i = 0; i < 6; i++) {
            const command = legalCommands(game)[0];
            applyCommand(game, command);
            states.push(JSON.stringify(game));
        }
        let now = game;
        for (let i = 5; i >= 0; i--) {
            now = undo(now);
            expect(JSON.stringify(now)).toBe(states[i]);
        }
        expect(undo(now)).toBeNull();
    });

    it('replay は、操作の列から同じ局面を作る', () => {
        const game = createGame({ seed: 4 });
        for (let i = 0; i < 5; i++) applyCommand(game, legalCommands(game)[0]);
        expect(replay({ seed: 4, commands: game.commands })).toEqual(game);
    });
});
