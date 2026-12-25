import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { startBoard, countPieces, cellOf, FIRST, SECOND } from '../public/js/rules.js';
import definition from '../server/src/game-definition.js';
import { playMatch } from '../scripts/cpu-match.mjs';

describe('交互の並び', () => {
    it('外周に沿って黒と白が交互に並び、12個ずつで点対称', () => {
        const b = startBoard(true);
        const ring = [];
        for (let c = 1; c < 7; c++) ring.push(b[cellOf(0, c)]);
        for (let r = 1; r < 7; r++) ring.push(b[cellOf(r, 7)]);
        for (let c = 6; c > 0; c--) ring.push(b[cellOf(7, c)]);
        for (let r = 6; r > 0; r--) ring.push(b[cellOf(r, 0)]);
        ring.forEach((v, i) => expect(v).toBe(i % 2 ? FIRST : SECOND));
        expect(countPieces(b)).toEqual({ 1: 12, 2: 12 });
        expect([...b].reverse()).toEqual(b);
    });

    it('設定のない部屋は、ふつうの並び', () => {
        const players = [{ name: 'A' }, { name: 'B' }];
        expect(definition.create({ players, settings: {} }).board).toEqual(startBoard());
        expect(definition.create({ players, settings: { setup: 'scrambled' } }).board).toEqual(startBoard(true));
    });

    it('CPU どうしの対局が終わり、記録から再現できる', () => {
        for (const [a, b] of [['easy', 'easy'], ['normal', 'easy'], ['strong', 'normal']]) {
            const { game } = playMatch({ a, b, aFirst: true, seed: 2, scrambled: true });
            expect(game.isOver()).toBe(true);
            const { players, options, commands } = game.persist();
            expect(Game.replay(players, options, commands).board).toEqual(game.board);
        }
    });
});
