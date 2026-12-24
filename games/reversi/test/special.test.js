import { describe, it, expect } from 'vitest';
import Game, { normalizeOptions } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { CARDS, dealCards, anywhereSquares, cornersOf } from '../public/js/special.js';
import { flipsFor, BLACK, WHITE, sqOf } from '../public/js/rules.js';
import definition from '../server/src/game-definition.js';

const players = (cpu = false, level = 'strong') => [0, 1].map(i => ({ name: `P${i}`, isCPU: cpu, cpuLevel: level }));

// 席0（黒）の札が card の対局を、4手進めた所
function gameWith(card, cpu = false, level = 'strong') {
    let seed = 0;
    while (dealCards(seed)[0] !== card) seed++;
    const game = new Game(players(cpu, level), { cards: true, seed });
    for (let i = 0; i < 4; i++) game.applyCommand(game.turnSeat(), { type: 'move', sq: game.moves()[0] });
    return game;
}

describe('特別な手', () => {
    it('指定しない対局は今までと同じ。協力・ミゼールとは組み合わせない', () => {
        const plain = new Game(players(), {});
        expect(plain.options).toEqual({});
        expect(createGameView(plain, 0).special).toBeUndefined();
        expect(() => normalizeOptions({ cards: true, coop: true })).toThrow();
        expect(() => normalizeOptions({ cards: true, misere: true })).toThrow();
        expect(dealCards(7)).toEqual(dealCards(7));
    });

    it('好きな所は、角以外の空きに置ける。1度だけ', () => {
        const game = gameWith('anywhere');
        expect(anywhereSquares(game.board, 8)).not.toContain(0);
        const sq = sqOf('b7');
        expect(game.applyCommand(0, { type: 'move', sq: 0, card: 'anywhere' })).toBe(false);
        expect(game.applyCommand(0, { type: 'move', sq, card: 'skip' })).toBe(false);
        expect(game.applyCommand(0, { type: 'move', sq, card: 'anywhere' })).toBe(true);
        expect(game.board[sq]).toBe(BLACK);
        expect(game.cardUsed).toEqual([true, false]);
        expect(Game.replay(game.players, game.options, game.commands).board).toEqual(game.board);
    });

    it('1回休みは、同じ人が続けて打つ。続けて打つ手は角にできない', () => {
        const game = gameWith('skip');
        const sq = game.moves().find(s => !cornersOf(8).includes(s));
        expect(game.applyCommand(0, { type: 'move', sq, card: 'skip' })).toBe(true);
        expect(game.current).toBe(0);
        expect(game.events.at(-1).type).toBe('skip');
        game.moves().forEach(s => expect(cornersOf(8)).not.toContain(s));
        expect(game.applyCommand(0, { type: 'move', sq: game.moves()[0] })).toBe(true);
        expect(game.current).toBe(1);
    });

    it('返されない石は、返らず、並びもそこで切れる。ビューは色と場所に分ける', () => {
        const game = gameWith('shield');
        const sq = game.moves()[0];
        expect(game.applyCommand(0, { type: 'move', sq, card: 'shield' })).toBe(true);
        const view = createGameView(game, 0);
        expect(view.board[sq]).toBe(BLACK);
        expect(view.shields).toEqual([sq]);
        expect(view.counts.black + view.counts.white).toBe(4 + game.ply);
        // 黒の返されない石を含む並びは、白が置いても返らない
        const board = Array(64).fill(0);
        board[sqOf('a1')] = WHITE;
        board[sqOf('b1')] = BLACK | 4;
        expect(flipsFor(board, sqOf('c1'), WHITE)).toEqual([]);
        board[sqOf('b1')] = BLACK;
        board[sqOf('a1')] = BLACK | 4;
        board[sqOf('b1')] = WHITE;
        expect(flipsFor(board, sqOf('c1'), BLACK)).toEqual([sqOf('b1')]);
    });

    it('サーバーの定義：合わない設定は断り、記録から同じ札を再現する', () => {
        const settings = definition.settings.validate({ cards: 'on' }, definition.settings.defaults());
        expect(() => definition.settings.validate({ rule: 'misere' }, settings)).toThrow(/ミゼール/);
        expect(() => definition.settings.validate({ team: 'coop' }, settings)).toThrow(/協力/);
        const game = definition.create({ players: players(), firstSeat: 0, settings, random: () => 0.5 });
        const view = definition.spectatorView(game);
        expect(view.special.cards).toEqual(game.cards);
        expect(view.special.usable).toBe(false);
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).cards).toEqual(game.cards);
    });

    it('どの強さの CPU どうしでも、最後まで進む', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            for (const card of Object.keys(CARDS)) {
                const game = gameWith(card, true, level);
                let steps = 0;
                while (!game.isOver() && steps++ < 100) expect(runCpuStep(game)).toBe(true);
                expect(game.isOver()).toBe(true);
                if (level !== 'strong') continue;
                expect(Game.replay(game.players, game.options, game.commands).board).toEqual(game.board);
            }
        }
    }, 120000);
});
