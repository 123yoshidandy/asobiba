import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, cardAt, removeError, legalCommands, isStuck, undo, replay, isAdjacent, pairedSlots, partnerSlots,
    slotRow, slotCol, slotIndex, remaining, removedCount, gridCount, mixSeed, seedFromText, SLOTS, DECK
} from '../public/js/game.js';
import { makeGame, cards, c } from './helpers.js';

describe('配る', () => {
    it('5×5の25枚の場と、27枚の山札。52枚がすべて別の札', () => {
        const game = createGame({ seed: 7 });
        expect(game.grid).toHaveLength(SLOTS);
        expect(SLOTS).toBe(25);
        expect(game.stock).toHaveLength(27);
        expect(new Set([...game.grid, ...game.stock]).size).toBe(DECK);
        expect(game.won).toBe(false);
        expect(remaining(game)).toBe(52);
        expect(removedCount(game)).toBe(0);
    });

    it('同じシードからは同じ配置になる', () => {
        expect(createGame({ seed: 99 })).toEqual(createGame({ seed: 99 }));
        expect(createGame({ seed: 99 }).grid).not.toEqual(createGame({ seed: 100 }).grid);
    });

    it('シードの混ぜ方は、同じ入力から同じ値になる', () => {
        expect(mixSeed(5, 1)).toBe(mixSeed(5, 1));
        expect(mixSeed(5, 1)).not.toBe(mixSeed(5, 2));
        expect(seedFromText('a')).toBe(seedFromText('a'));
    });
});

describe('隣り合う', () => {
    it('行と列の番号が行き来できる', () => {
        for (let i = 0; i < SLOTS; i++) expect(slotIndex(slotRow(i), slotCol(i))).toBe(i);
        expect([slotRow(0), slotCol(0), slotRow(7), slotCol(7), slotRow(24), slotCol(24)]).toEqual([0, 0, 1, 2, 4, 4]);
    });

    it('縦・横・斜めの8方向が隣り合う', () => {
        expect(isAdjacent(6, 7)).toBe(true); // 横
        expect(isAdjacent(6, 11)).toBe(true); // 縦
        expect(isAdjacent(6, 12)).toBe(true); // 斜め（右下）
        expect(isAdjacent(6, 10)).toBe(true); // 斜め（左下）
        expect(isAdjacent(6, 0)).toBe(true); // 斜め（左上）
        expect(isAdjacent(6, 8)).toBe(false); // 1枚あく
        expect(isAdjacent(6, 16)).toBe(false);
        expect(isAdjacent(6, 6)).toBe(false);
    });

    it('行の端は、次の行の頭と隣り合わない', () => {
        expect(isAdjacent(4, 5)).toBe(false);
        expect(isAdjacent(4, 10)).toBe(false);
        expect(isAdjacent(4, 9)).toBe(true);
        expect(isAdjacent(9, 10)).toBe(false);
    });

    it('場の外の番号は隣り合わない', () => {
        expect(isAdjacent(24, 25)).toBe(false);
        expect(isAdjacent(-1, 0)).toBe(false);
        expect(isAdjacent(0.5, 1)).toBe(false);
    });
});

describe('取る', () => {
    it('隣り合う同じ数字の2枚を取れる（スートは関係ない）', () => {
        // 1行目：S7 H7 D2 C9 S3、2行目：H4 D7 C5
        const game = makeGame({ grid: 'S7 H7 D2 C9 S3 H4 D7 C5' });
        expect(removeError(game, { a: 0, b: 1 })).toBeNull(); // 横
        expect(removeError(game, { a: 1, b: 6 })).toBeNull(); // 縦（0行1列と1行1列）
        expect(removeError(game, { a: 0, b: 6 })).toBeNull(); // 斜め
        expect(removeError(game, { a: 0, b: 2 })).toMatch(/隣り合って/); // 同じ数字でも、1枚あく
        expect(removeError(game, { a: 0, b: 5 })).toMatch(/数字が違い/); // 縦に隣り合うが 7 と 4
        expect(removeError(game, { a: 0, b: 0 })).toBeTruthy();
        expect(removeError(game, { a: 0, b: 20 })).toBeTruthy(); // 空き
        expect(cardAt(game, 0)).toBe(c('S7'));
        expect(cardAt(game, 20)).toBeNull();
    });

    it('2枚取ると、残りが左上へ詰まり、山札から補充される', () => {
        // 25枚の場。H2（1番）と D2（2番）が隣り合う同じ数字。ほかは並びのためだけの札
        const names = 'SA H2 D2 C3 S4 H5 D6 C7 S8 H9 DA C4 S5 H6 D7 C8 S9 HA D3 C5 S6 H7 D8 C9 CA'.split(' ');
        const game = makeGame({ grid: names.join(' '), stock: 'DT CT HT' });
        expect(applyCommand(game, { type: 'remove', a: 1, b: 2 }).ok).toBe(true);
        expect(game.grid.slice(0, 4)).toEqual(cards('SA C3 S4 H5'));
        // 取った2枚のあとの23枚は前へ詰まり、最後の2か所に山札の先頭の2枚（DT・CT）が入る
        expect(game.grid[22]).toBe(c('CA'));
        expect(game.grid[23]).toBe(c('DT'));
        expect(game.grid[24]).toBe(c('CT'));
        expect(game.stock).toEqual(cards('HT'));
        expect(game.commands).toEqual([{ type: 'remove', a: 1, b: 2 }]);
    });

    it('詰めたあとの並びの順は変わらない', () => {
        const game = makeGame({ grid: 'SA S2 H2 S3 S4 S5 S6 S7 S8 S9', stock: '' });
        applyCommand(game, { type: 'remove', a: 1, b: 2 });
        expect(game.grid.filter(card => card >= 0)).toEqual(cards('SA S3 S4 S5 S6 S7 S8 S9'));
        expect(game.grid.slice(8).every(card => card === -1)).toBe(true);
    });

    it('山札がなければ、補充せずに場が減る。山札が足りなければ、ある分だけ補充する', () => {
        const game = makeGame({ grid: Array.from({ length: 25 }, (_, i) => 'SHDC'[i % 4] + 'A23456789TJQK'[Math.floor(i / 4)]).join(' '), stock: 'DK' });
        // 25枚のうち、0 番（SA）と 1 番（HA）が隣り合う同じ数字
        expect(applyCommand(game, { type: 'remove', a: 0, b: 1 }).ok).toBe(true);
        expect(gridCount(game)).toBe(24);
        expect(game.stock).toEqual([]);
        expect(game.grid[23]).toBe(c('DK'));
        expect(game.grid[24]).toBe(-1);
    });

    it('取れない操作は、局面を変えずに断る', () => {
        const game = makeGame({ grid: 'S7 H7 D2 C9' });
        const before = JSON.stringify(game);
        for (const bad of [{ type: 'remove', a: 0, b: 2 }, { type: 'remove', a: 0, b: 3 }, { type: 'remove', a: 0 }, { type: 'draw' }, { type: 'remove', a: 0, b: 0 }, null]) {
            expect(applyCommand(game, bad).ok).toBe(false);
        }
        expect(JSON.stringify(game)).toBe(before);
    });

    it('a と b は、どちらの順でも同じ操作になる', () => {
        const game = makeGame({ grid: 'S7 H7 D2' });
        expect(applyCommand(game, { type: 'remove', a: 1, b: 0 }).ok).toBe(true);
        expect(game.commands).toEqual([{ type: 'remove', a: 0, b: 1 }]);
    });
});

describe('上がり・行き詰まり', () => {
    it('場の札をすべて取れば上がり', () => {
        const game = makeGame({ grid: 'S7 H7' });
        const result = applyCommand(game, { type: 'remove', a: 0, b: 1 });
        expect(result.events.map(event => event.type)).toEqual(['remove', 'win']);
        expect(game.won).toBe(true);
        expect(legalCommands(game)).toEqual([]);
        expect(isStuck(game)).toBe(false);
        expect(applyCommand(game, { type: 'remove', a: 0, b: 1 }).ok).toBe(false);
    });

    it('山札があっても、取れる組がなければ行き詰まり', () => {
        const game = makeGame({ grid: 'S7 H8 D9', stock: 'C7' });
        expect(legalCommands(game)).toEqual([]);
        expect(isStuck(game)).toBe(true);
    });

    it('できる操作は、隣り合う同じ数字の組すべて', () => {
        const game = makeGame({ grid: 'S7 H7 D7 C9 S9' });
        expect(legalCommands(game)).toEqual([
            { type: 'remove', a: 0, b: 1 }, { type: 'remove', a: 1, b: 2 }, { type: 'remove', a: 3, b: 4 }
        ]);
        expect([...pairedSlots(game)].sort()).toEqual([0, 1, 2, 3, 4]);
    });

    it('選んだ札と組になる札だけを返す', () => {
        const game = makeGame({ grid: 'S7 H7 D7 C9 S9' });
        expect([...partnerSlots(game, 1)].sort()).toEqual([0, 2]);
        expect([...partnerSlots(game, 0)]).toEqual([1]);
        expect([...partnerSlots(makeGame({ grid: 'S7 C9' }), 0)]).toEqual([]);
    });

    it('取った組の選び方で、そのあとが変わる（7が3枚の並び）', () => {
        const game = makeGame({ grid: 'S7 H7 D7 C9', stock: '' });
        const a = JSON.parse(JSON.stringify(game));
        applyCommand(a, { type: 'remove', a: 0, b: 1 });
        expect(a.grid.slice(0, 2)).toEqual(cards('D7 C9'));
        const b = JSON.parse(JSON.stringify(game));
        applyCommand(b, { type: 'remove', a: 1, b: 2 });
        expect(b.grid.slice(0, 2)).toEqual(cards('S7 C9'));
    });
});

describe('元に戻す', () => {
    it('最後の操作を除いた局面に戻る', () => {
        const game = createGame({ seed: 12 });
        const first = legalCommands(game)[0];
        if (!first) return;
        const start = JSON.parse(JSON.stringify(game));
        expect(applyCommand(game, first).ok).toBe(true);
        expect(undo(game)).toEqual(start);
        expect(undo(start)).toBeNull();
    });
});

describe('再現', () => {
    it('シードと操作の列から同じ局面になる', () => {
        const game = createGame({ seed: 5 });
        for (let i = 0; i < 5; i++) {
            const next = legalCommands(game)[0];
            if (!next) break;
            applyCommand(game, next);
        }
        expect(replay({ seed: 5, commands: game.commands })).toEqual(game);
    });
});
