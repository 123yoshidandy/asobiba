import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, suggest } from '../public/js/cpu-player.js';
import { analyze, boardAfter } from '../public/js/engine.js';
import { ATK, DEF, capturesOf, legalMoves, startBoard } from '../public/js/rules.js';
import { boardOf, sq } from './helpers.js';

const players = (cpu = [false, false], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

describe('丸腰の王', () => {
    it('王と守り手で挟んでも取れない。設定がなければ取れる', () => {
        const board = boardOf(11, [[4, 3]], [[7, 4]], [4, 2]);
        expect(capturesOf(board, 11, sq([7, 4]), sq([4, 4]))).toEqual([sq([4, 3])]);
        expect(capturesOf(board, 11, sq([7, 4]), sq([4, 4]), true)).toEqual([]);
        expect(Array.from(boardAfter(board, 11, sq([7, 4]), sq([4, 4]), true))[sq([4, 3])]).not.toBe(0);
        expect(Array.from(boardAfter(board, 11, sq([7, 4]), sq([4, 4])))[sq([4, 3])]).toBe(0);
    });

    it('王が動いても取れない。角と空の玉座は、これまでどおり挟みに使える', () => {
        const board = boardOf(11, [[4, 3]], [[4, 2]], [7, 4]);
        expect(capturesOf(board, 11, sq([7, 4]), sq([4, 4]))).toEqual([sq([4, 3])]);
        expect(capturesOf(board, 11, sq([7, 4]), sq([4, 4]), true)).toEqual([]);
        const corner = boardOf(11, [[0, 1]], [[3, 2]]);
        expect(capturesOf(corner, 11, sq([3, 2]), sq([0, 2]), true)).toEqual([sq([0, 1])]);
    });

    it('CPU の読みとルールの取りが一致する', () => {
        const { scored } = analyze(startBoard(7), 7, ATK, { depth: 2, unarmed: true });
        expect(scored).toHaveLength(legalMoves(startBoard(7), 7, ATK, true).length);
        expect(analyze(startBoard(7), 7, DEF, { depth: 1, unarmed: true }).scored.length).toBeGreaterThan(0);
    });

    it('CPU どうしの対局が終わり、記録から再現できる。ヒントも打てる', () => {
        ['easy', 'normal', 'strong'].forEach(level => {
            const game = new Game(players([true, true], level), { size: 7, unarmed: true });
            expect(createGameView(game, 0).unarmed).toBe(true);
            expect(suggest(game, 0).type).toBe('move');
            let steps = 0;
            while (!game.isOver() && steps++ < 400) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver(), level).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(saved.options.unarmed).toBe(true);
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect([again.winner, again.winReason, again.board]).toEqual([game.winner, game.winReason, game.board]);
        });
    });

    it('部屋の設定：unarmed のときだけ丸腰。古い部屋は王も取る', () => {
        const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat: 0 });
        expect(create({ king: 'unarmed' }).unarmed).toBe(true);
        expect(create({ king: 'armed' }).unarmed).toBe(false);
        expect(create({}).unarmed).toBe(false);
        expect('unarmed' in createGameView(create({}), 0)).toBe(false);
    });
});
