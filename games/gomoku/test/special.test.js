import { describe, it, expect } from 'vitest';
import Game, { normalizeOptions } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, decide } from '../public/js/cpu-player.js';
import { CARDS, CARD_FROM, dealCards, applyCard, cardCommand, cardTargets } from '../public/js/special.js';
import { EMPTY, BLACK, WHITE } from '../public/js/rules.js';
import definition from '../server/src/game-definition.js';
import { players, at, mv, playMoves, board15, snapshot } from './helpers.js';

// 席0が黒で、札が card になるシードの対局
function gameWith(card, cpu = [false, false], level = 'strong') {
    let seed = 0;
    while (dealCards(seed)[0] !== card) seed++;
    return new Game(players(cpu, level), { size: 15, seed, black: 0, variant: 'special' });
}
const opening = (game) => playMoves(game, [at(15, 7, 7), at(15, 0, 0), at(15, 7, 8), at(15, 0, 2)]);

describe('特別な手', () => {
    it('札はシードから1人1枚。指定しない対局には札がない', () => {
        expect(dealCards(5)).toEqual(dealCards(5));
        dealCards(5).forEach(card => expect(Object.keys(CARDS)).toContain(card));
        const plain = new Game(players(), { size: 15, black: 0 });
        expect(plain.cards).toBeNull();
        expect(createGameView(plain, 0).special).toBeUndefined();
    });

    it('3人・協力・スワップ・重力とは組み合わせない', () => {
        for (const extra of [{ trio: true }, { coop: true }, { swap: true }, { field: 'gravity' }]) {
            expect(() => normalizeOptions({ variant: 'special', ...extra })).toThrow();
        }
        expect(normalizeOptions({ variant: 'special', field: 'torus' }).field).toBe('torus');
    });

    it('5手目から、持っている札を1度だけ使える', () => {
        const game = gameWith('double');
        const command = cardCommand('double', [at(15, 10, 3), at(15, 12, 9)]);
        const early = snapshot(game);
        expect(game.applyCommand(0, command)).toBe(false);
        expect(snapshot(game)).toBe(early);
        opening(game);
        expect(game.moveNumber).toBe(CARD_FROM);
        expect(game.applyCommand(0, { ...command, card: 'remove' })).toBe(false);
        expect(game.applyCommand(0, command)).toBe(true);
        expect(game.moveNumber).toBe(CARD_FROM + 1);
        expect(game.board[at(15, 10, 3)]).toBe(BLACK);
        expect(game.board[at(15, 12, 9)]).toBe(BLACK);
        expect(game.current).toBe(1);
        playMoves(game, [at(15, 0, 4)]);
        expect(game.applyCommand(0, cardCommand('double', [at(15, 14, 0), at(15, 14, 9)]))).toBe(false);
        const again = Game.replay(game.players, game.options, game.commands);
        expect(again.board).toEqual(game.board);
        expect(again.cardUsed).toEqual([true, false]);
    });

    it('札を使う番は、四を作れない', () => {
        const board = board15({ X: [[7, 3], [7, 4], [7, 5]], O: [[0, 0]] });
        expect(applyCard(board, 15, BLACK, 'double', { sq: at(15, 7, 6), sq2: at(15, 12, 12) }).error).toBeTruthy();
        expect(applyCard(board, 15, BLACK, 'double', { sq: at(15, 12, 12), sq2: at(15, 7, 6) }).error).toBeTruthy();
        expect(cardTargets(board, 15, BLACK, 'double', [])).not.toContain(at(15, 7, 6));
        expect(applyCard(board, 15, BLACK, 'double', { sq: at(15, 12, 12), sq2: at(15, 2, 12) }).error).toBeUndefined();
    });

    it('取り除く・石を動かすは、そのあと1つ置く。元の点には置けない', () => {
        const board = board15({ X: [[7, 7]], O: [[8, 8]] });
        const removed = applyCard(board, 15, BLACK, 'remove', { from: at(15, 8, 8), sq: at(15, 2, 2) });
        expect(removed.board[at(15, 8, 8)]).toBe(EMPTY);
        expect(removed.board[at(15, 2, 2)]).toBe(BLACK);
        expect(applyCard(board, 15, BLACK, 'remove', { from: at(15, 8, 8), sq: at(15, 8, 8) }).error).toBeTruthy();
        expect(applyCard(board, 15, BLACK, 'remove', { from: at(15, 7, 7), sq: at(15, 2, 2) }).error).toBeTruthy();
        const shifted = applyCard(board, 15, BLACK, 'shift', { from: at(15, 7, 7), to: at(15, 2, 2), sq: at(15, 3, 9) });
        expect(shifted.board[at(15, 7, 7)]).toBe(EMPTY);
        expect(shifted.board[at(15, 2, 2)]).toBe(BLACK);
        expect(applyCard(board, 15, BLACK, 'shift', { from: at(15, 7, 7), to: at(15, 2, 2), sq: at(15, 7, 7) }).error).toBeTruthy();
        expect(applyCard(board, 15, WHITE, 'shift', { from: at(15, 7, 7), to: at(15, 2, 2), sq: at(15, 3, 9) }).error).toBeTruthy();
    });

    it('つよいは、止めきれない相手の形を札で崩す', () => {
        const game = gameWith('double');
        // 白の活四（両端が空き）
        playMoves(game, [at(15, 0, 0), at(15, 7, 3), at(15, 0, 2), at(15, 7, 4), at(15, 0, 4), at(15, 7, 5), at(15, 0, 6), at(15, 7, 6)]);
        const command = decide(createGameView(game, 0), 'strong');
        expect(command.type).toBe('card');
        expect([command.sq, command.sq2].sort((a, b) => a - b)).toEqual([at(15, 7, 2), at(15, 7, 7)]);
    });

    it('サーバーの定義でも使え、ビューに札を入れる（シードは入れない）。合わない設定は理由を出して断る', () => {
        const settings = definition.settings.validate({ variant: 'special' }, definition.settings.defaults());
        expect(settings.variant).toBe('special');
        expect(() => definition.settings.validate({ swap: 'on' }, settings)).toThrow(/スワップ/);
        expect(() => definition.settings.validate({ team: 'coop' }, settings)).toThrow(/協力/);
        expect(definition.settings.validate({ count: '3' }, settings).variant).toBe('standard');
        expect(definition.settings.validate({ field: 'gravity' }, settings).variant).toBe('standard');
        const game = definition.create({ players: players(), settings, random: () => 0.5, now: 0 });
        const view = definition.spectatorView(game);
        expect(view.special.cards).toEqual(game.cards);
        expect(view.special.usable).toBe(false);
        expect(view.options.seed).toBeUndefined();
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).cards).toEqual(game.cards);
    });

    it('どの強さの CPU どうしでも、最後まで進む', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            for (const card of Object.keys(CARDS)) {
                const game = gameWith(card, [true, true], level);
                let steps = 0;
                while (!game.isOver() && steps++ < 250) expect(runCpuStep(game)).toBe(true);
                expect(game.isOver()).toBe(true);
            }
        }
    }, 120000);
});
