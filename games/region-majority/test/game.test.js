import { describe, it, expect } from 'vitest';
import Game, { ROUNDS } from '../public/js/game.js';
import { REGIONS, regionPoints, playCard, cloneBoard, centersOf } from '../public/js/rules.js';
import { chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { playMatch } from '../scripts/cpu-match.mjs';

const newGame = (n = 3, seed = 5) => new Game(Array.from({ length: n }, (_, i) => ({ name: `P${i}` })), { seed });
const emptyBoard = (n = 3) => ({
    counts: REGIONS.map(() => Array(n).fill(0)), reserve: Array(n).fill(20), scores: Array(n).fill(0),
    flags: Array(n).fill(null), fairs: REGIONS.map(() => 0)
});

describe('地図と決算', () => {
    it('となりの関係は、どちらから見ても同じ', () => {
        REGIONS.forEach((region, a) => region.near.forEach(b => expect(REGIONS[b].near).toContain(a)));
    });

    it('同じ人数の人は下の順位の点をもらい、旗は2人分、市は点を増やす', () => {
        const board = emptyBoard();
        board.counts[3] = [3, 3, 2];
        expect(regionPoints(board, 3)).toEqual([4, 4, 2]);
        board.flags[2] = 3;
        expect(regionPoints(board, 3)).toEqual([2, 2, 7]);
        board.fairs[3] = 1;
        expect(regionPoints(board, 3)).toEqual([2, 2, 10]);
    });

    it('送り先は、1つの郷とそのとなりの中だけ', () => {
        expect(centersOf([0, 1, 3]).length).toBeGreaterThan(0);
        expect(centersOf([0, 7])).toEqual([]);
        expect(playCard(emptyBoard(), 0, 'army', [0, 7], {})).toBeTruthy();
    });

    it('追い立ては自分の駒がある郷からだけで、年貢は単独首位の郷だけ', () => {
        const board = emptyBoard();
        board.counts[0] = [0, 2, 0];
        expect(playCard(cloneBoard(board), 0, 'drive', [], { moves: [[0, 1, 1]] })).toBeTruthy();
        expect(playCard(cloneBoard(board), 0, 'tax', [], { region: 0 })).toBeTruthy();
        const own = cloneBoard(board);
        expect(playCard(own, 1, 'tax', [], { region: 0 })).toBeNull();
        expect(own.scores[1]).toBe(REGIONS[0].values[1]);
    });
});

describe('進行', () => {
    it('断った手は状態を変えない', () => {
        const game = newGame();
        const before = JSON.stringify(game.state);
        expect(game.applyCommand(game.current, { type: 'turn', card: 99, place: [] })).toBe(false);
        expect(game.applyCommand(game.current, { type: 'turn', card: 0, place: [0, 0, 0, 0, 0] })).toBe(false);
        expect(JSON.stringify(game.state)).toBe(before);
    });

    it('CPU どうしの対局は9回と3回の決算で終わり、記録から同じ状態になる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            for (const n of [2, 4]) {
                const game = playMatch({ levels: Array(n).fill(level), seed: 11 });
                expect(game.isOver()).toBe(true);
                expect(game.commands).toHaveLength(ROUNDS * n);
                const { players, options, commands } = game.persist();
                expect(Game.replay(players, options, commands).state).toEqual(game.state);
            }
        }
    });

    it('ビューに山札は入らず、CPU は山札の並びで手を変えない', () => {
        const game = newGame();
        const view = JSON.stringify(createGameView(game, 0));
        expect(view).not.toContain('deck');
        expect(view).not.toContain('seed');
        const command = chooseCpuCommand(game, game.current, PROFILES.strong);
        game.state.deck.reverse();
        expect(chooseCpuCommand(game, game.current, PROFILES.strong)).toEqual(command);
    });
});
