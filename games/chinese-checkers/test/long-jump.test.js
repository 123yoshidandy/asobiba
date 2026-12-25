import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { reachFrom, checkPath, emptyBoard } from '../public/js/rules.js';
import definition from '../server/src/game-definition.js';
import { playMatch } from '../scripts/cpu-match.mjs';
import { players, at } from './helpers.js';

// 9段目（行 8）の左端から右へ
const row = (...xs) => {
    const board = emptyBoard();
    xs.forEach(x => { board[at(8, x)] = 1; });
    return board;
};

describe('長跳び', () => {
    it('離れた駒を、対称に跳び越える。長跳びでなければ跳べない', () => {
        const board = row(4, 10);   // 間の空きは2つ。向こうも2つ空いて、その先（x=16）に着く
        const to = at(8, 16);
        expect(reachFrom(board, at(8, 4), true).map(m => m.to)).toContain(to);
        expect(reachFrom(board, at(8, 4)).map(m => m.to)).not.toContain(to);
        expect(checkPath(board, 0, [at(8, 4), to], true).ok).toBe(true);
        expect(checkPath(board, 0, [at(8, 4), to]).ok).toBe(false);
    });

    it('向こう側に駒があれば跳べない', () => {
        for (const x of [12, 14, 16]) {
            expect(checkPath(row(4, 10, x), 0, [at(8, 4), at(8, 16)], true).ok).toBe(false);
        }
    });

    it('設定のない対局と古い部屋は、隣の駒だけを跳ぶ', () => {
        expect(new Game(players()).longJump).toBe(false);
        const names = [{ name: 'A' }, { name: 'B' }];
        expect(definition.create({ players: names, settings: {} }).longJump).toBe(false);
        expect(definition.create({ players: names, settings: { jump: 'long' } }).longJump).toBe(true);
    });

    it('記録から再現できて、CPU どうしの対局が終わる', () => {
        for (const levels of [['easy', 'easy'], ['normal', 'normal', 'normal'], ['strong', 'normal']]) {
            const { game } = playMatch({ levels, seed: 3, longJump: true });
            expect(game.isOver()).toBe(true);
            const { players: list, options, commands } = game.persist();
            expect(Game.replay(list, options, commands).board).toEqual(game.board);
        }
    });
});
