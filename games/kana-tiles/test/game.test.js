import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { evaluate, CENTER, SIZE, premiumAt } from '../public/js/rules.js';
import { TILE_COUNTS, TILE_POINTS } from '../public/js/tiles.js';
import { allMoves, normalizeLevel, CPU_OPTIONS } from '../public/js/cpu-player.js';
import { normalizeWord } from '../public/js/kana.js';
import { WORDS } from '../public/js/words.js';
import definition from '../server/src/game-definition.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';

const people = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}` }));
const empty = () => Array(SIZE * SIZE).fill(null);
const row = (from, word) => [...word].map((tile, i) => ({ at: from + i, tile }));

describe('言葉の一覧と牌', () => {
    it('3000語以上で、重なりがない', () => {
        expect(WORDS.length).toBeGreaterThanOrEqual(3000);
        expect(new Set(WORDS).size).toBe(WORDS.length);
    });

    it('一覧の字はすべて牌にあり、点がある', () => {
        const chars = new Set([...WORDS.map(normalizeWord).join('')]);
        expect([...chars].filter((ch) => !TILE_COUNTS[ch])).toEqual([]);
        expect(Object.keys(TILE_COUNTS).filter((ch) => !TILE_POINTS[ch])).toEqual([]);
    });
});

describe('置き方', () => {
    it('最初は中央を通る2枚以上の言葉', () => {
        const board = empty();
        expect(evaluate(board, ['い', 'ぬ'], row(0, 'いぬ')).error).toBeTruthy();
        expect(evaluate(board, ['い'], row(CENTER, 'い')).error).toBeTruthy();
        const result = evaluate(board, ['い', 'ぬ'], row(CENTER, 'いぬ'));
        expect(premiumAt(CENTER)).toBe('D');
        expect(result.points).toBe((TILE_POINTS['い'] + TILE_POINTS['ぬ']) * 2);
    });

    it('横にできる言葉も、全部言葉になること', () => {
        const board = empty();
        board[CENTER] = 'い';
        board[CENTER + 1] = 'ぬ';
        expect(evaluate(board, ['ぬ'], [{ at: CENTER + SIZE, tile: 'ぬ' }]).words.map((w) => w.text)).toContain('いぬ');
        expect(evaluate(board, ['ぬ', 'ぬ'], row(CENTER + SIZE, 'ぬぬ')).error).toBeTruthy();
        expect(evaluate(board, ['い', 'ぬ'], row(0, 'いぬ')).error).toBeTruthy();
        expect(evaluate(board, [], [{ at: CENTER - 1, tile: 'か' }]).error).toBeTruthy();
    });

    it('濁点は同じ牌で読む', () => {
        expect(evaluate(empty(), ['か', 'き'], row(CENTER, 'かき')).words[0].text).toContain('かき');
    });
});

describe('進行', () => {
    it('番でない人の操作は断り、交換とパスが続くと終わる', () => {
        const game = new Game(people(2), { seed: 1 });
        expect(game.applyCommand(1, { type: 'pass' })).toBe(false);
        expect(game.applyCommand(0, { type: 'exchange', tiles: [game.racks[0][0]] })).toBe(true);
        for (let i = 0; i < 5; i++) expect(game.applyCommand(game.turn, { type: 'pass' })).toBe(true);
        expect(game.isOver()).toBe(true);
    });

    it('CPU だけの対局は、どの強さ・人数でも終わり、記録から再現できる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            for (const count of [2, 4]) {
                const { game } = playMatch({ levels: Array(count).fill(level), seed: count });
                expect(game.isOver()).toBe(true);
                const { players, options, commands } = game.persist();
                const again = Game.replay(players, options, commands);
                expect(again.scores).toEqual(game.scores);
                expect(again.board).toEqual(game.board);
            }
        }
    });

    it('ほかの人の手元と山の並びは、ビューに出ない', () => {
        const game = new Game(people(3), { seed: 3 });
        const other = new Game(people(3), { seed: 3 });
        other.racks[1] = ['ぬ', 'ぬ', 'ぬ', 'ぬ', 'ぬ', 'ぬ', 'ぬ'];
        other.bag.reverse();
        expect(createGameView(other, 0)).toEqual(createGameView(game, 0));
        expect(createGameView(game, null).rack).toEqual([]);
        expect(JSON.stringify(createGameView(game, 0))).not.toContain('seed');
    });
});

describe('CPU', () => {
    it('見つけた手はすべて置ける', () => {
        const game = new Game(people(2), { seed: 2 });
        const moves = allMoves(game.board, game.racks[0]);
        expect(moves.length).toBeGreaterThan(0);
        for (const move of moves) expect(evaluate(game.board, game.racks[0], move.tiles).points).toBe(move.points);
    });

    it('画面で選べる強さが、そのまま CPU に渡る', () => {
        for (const { value } of CPU_OPTIONS) {
            expect(normalizeLevel(value)).toBe(value);
            const settings = definition.settings.validate({ cpuLevel: value }, definition.settings.defaults());
            expect(definition.create({ players: people(2), settings, random: () => 0.5 }).options.cpuLevel).toBe(value);
        }
    });

    it('強いほど勝ち、1手は2秒以内', () => {
        for (const [a, b] of [['strong', 'normal'], ['normal', 'easy']]) {
            const result = runMatches({ games: 12, a, b });
            expect(result.stuck).toBe(0);
            expect(result.win).toBeGreaterThanOrEqual(0.6);
            expect(result.slowestMs).toBeLessThan(2000);
        }
    });
});
