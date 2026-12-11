import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, runCpuStep, cpuActors } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, setup, send } from './helpers.js';

describe('CPU の強さ', () => {
    it('強さは3段階で、古い名前は読み替える（知らない値はふつう）', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('strong')).toBe('strong');
        [undefined, null, 3, 'toString', {}].forEach(x => expect(normalizeLevel(x)).toBe('normal'));
    });

    it('同じ状態なら、同じ手を打つ（記録の再現がずれない）', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const a = makeGame(21, { count: 3, cpu: true });
            const b = makeGame(21, { count: 3, cpu: true });
            for (let i = 0; i < 40 && !a.isOver(); i++) {
                runCpuStep(a, a.turn, PROFILES[level]);
                runCpuStep(b, b.turn, PROFILES[level]);
            }
            expect(JSON.stringify(a.commands)).toBe(JSON.stringify(b.commands));
        }
    });

    it('どの強さも、必ず前に進み、終わる（手が断られたら引く）', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = makeGame(5, { count: 4, cpu: true });
            let steps = 0;
            while (!game.isOver() && steps++ < 1000) expect(runCpuStep(game, cpuActors(game)[0], PROFILES[level])).toBe(true);
            expect(game.isOver()).toBe(true);
        }
    });
});

describe('CPU の手', () => {
    it('最初の出しは、30点以上になる組み合わせだけを出す', () => {
        const game = makeGame(1);
        setup(game, { hands: [['B2a', 'B3a', 'B4a', 'R9a', 'G1a'], ['O1a', 'O5a']] });
        expect(chooseCpuCommand(game, 0, PROFILES.normal)).toEqual({ type: 'draw' });
        game.players[0].hand.push('O10a', 'O11a', 'O12a');
        const command = chooseCpuCommand(game, 0, PROFILES.normal);
        expect(command.type).toBe('play');
        expect(command.table.flat().sort()).toEqual(['B2a', 'B3a', 'B4a', 'O10a', 'O11a', 'O12a']);
    });

    it('ふつうは、出せる枚数がいちばん多くなるように組む（場の組にも足す）', () => {
        const game = makeGame(1);
        setup(game, {
            hands: [['R4a', 'R5a', 'R6a', 'B7a', 'G9a', 'O1a'], ['O2a']], melded: [true, true],
            table: [['B3b', 'B4b', 'B5b', 'B6b']]
        });
        const command = chooseCpuCommand(game, 0, PROFILES.normal);
        expect(command.type).toBe('play');
        const onTable = command.table.flat();
        expect(onTable).toContain('B7a');     // 青のランに足す
        ['R4a', 'R5a', 'R6a'].forEach(t => expect(onTable).toContain(t));
    });

    it('つよいは、場のランの端を外して、手札のタイルと組む', () => {
        const game = makeGame(1);
        setup(game, {
            hands: [['B6a', 'O6a', 'G13a'], ['O2a']], melded: [true, true],
            table: [['R3b', 'R4b', 'R5b', 'R6b']]
        });
        expect(chooseCpuCommand(game, 0, PROFILES.normal)).toEqual({ type: 'draw' });
        const command = chooseCpuCommand(game, 0, PROFILES.strong);
        expect(command.type).toBe('play');
        expect(send(game, 0, command)).toBe(true);
        expect(game.players[0].hand).toEqual(['G13a']);
    });

    it('つよいは、場のジョーカーを手札のタイルと入れ替えて、別の組に使う', () => {
        const game = makeGame(1);
        setup(game, {
            hands: [['R6a', 'B4a', 'G4a', 'O13a'], ['O2a']], melded: [true, true],
            table: [['R5b', 'J1', 'R7b']]
        });
        const command = chooseCpuCommand(game, 0, PROFILES.strong);
        expect(command.type).toBe('play');
        expect(send(game, 0, command)).toBe(true);
        expect(game.players[0].hand).toEqual(['O13a']);
        expect(game.table.flat()).toContain('J1');
    });

    it('つよいは、手札のジョーカーを、上がれないうちは取っておく', () => {
        const game = makeGame(1);
        setup(game, {
            hands: [['J1', 'R5a', 'R6a', 'B2a', 'G9a', 'O12a'], ['O2a']], melded: [true, true],
            table: [['B3b', 'B4b', 'B5b']]
        });
        const strong = chooseCpuCommand(game, 0, PROFILES.strong);
        expect(strong.type).toBe('play');
        expect(strong.table.flat()).not.toContain('J1');     // 青のランに B2 を足すだけ
        const normal = chooseCpuCommand(game, 0, PROFILES.normal);
        expect(normal.type).toBe('play');
        expect(normal.table.flat()).toContain('J1');
    });
});

describe('CPU 同士の対戦（強さの差）', () => {
    // 少ない試合数で、決まった順に比べる（シードが決まっているので、毎回同じ結果）
    it('つよいは、ふつうに勝ち越す', () => {
        const r = runMatches({ games: 24, profiles: ['strong', 'normal'] });
        expect(r.stuck).toBe(0);
        expect(r.wins[0]).toBeGreaterThan(r.wins[1] * 1.5);
    });

    it('ふつうは、やさしいに勝ち越す', () => {
        const r = runMatches({ games: 24, profiles: ['normal', 'easy'] });
        expect(r.stuck).toBe(0);
        expect(r.wins[0]).toBeGreaterThan(r.wins[1] * 1.5);
    });

    it('全員がやさしいでも、止まらずに終わる', () => {
        const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }, { name: 'c', isCPU: true }], { seed: 3 });
        let steps = 0;
        while (!game.isOver() && steps++ < 1000) runCpuStep(game, game.turn, PROFILES.easy);
        expect(game.isOver()).toBe(true);
    });
});
