import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, undo, turnPiece, trayPieces } from '../public/js/game.js';
import { emptyStats, normalizeStats, recordGame } from '../public/js/stats.js';
import adapter from '../public/js/race-adapter.js';

const upright = (game, piece) => { while (game.rot[piece] !== 0) turnPiece(game, piece); };

describe('回転', () => {
    it('シードから決まる向きで始まり、正しい向きのときだけはまる', () => {
        const game = createGame({ seed: 3, count: 24, rotate: true });
        expect(game.rot).toEqual(createGame({ seed: 3, count: 24, rotate: true }).rot);
        expect(new Set(game.rot).size).toBeGreaterThan(1);
        const piece = game.rot.findIndex(v => v !== 0);
        expect(applyCommand(game, { type: 'place', piece }).ok).toBe(false);
        upright(game, piece);
        expect(applyCommand(game, { type: 'place', piece }).ok).toBe(true);
        expect(turnPiece(game, piece)).toBe(false);
    });

    it('回転なし（古い保存）は、向きがすべて 0 で回せない', () => {
        const game = replay({ seed: 3, count: 24, commands: [{ type: 'place', piece: 0 }] });
        expect(game.rot.every(v => v === 0)).toBe(true);
        expect(turnPiece(game, 1)).toBe(false);
    });

    it('向きも保存から戻り、元に戻しても残る。全部はめて上がる', () => {
        const game = createGame({ seed: 11, count: 12, rotate: true });
        const [first, second] = trayPieces(game);
        upright(game, first);
        applyCommand(game, { type: 'place', piece: first });
        turnPiece(game, second);
        const saved = JSON.parse(JSON.stringify({ seed: 11, count: 12, picture: game.picture, rotate: true, rot: game.rot, commands: game.commands }));
        expect(replay(saved)).toEqual(game);
        expect(undo(game).rot).toEqual(game.rot);
        for (const piece of trayPieces(game)) {
            upright(game, piece);
            applyCommand(game, { type: 'place', piece });
        }
        expect(game.won).toBe(true);
    });

    it('記録は回転なしと別に残す。古い記録も読める', () => {
        const stats = emptyStats();
        recordGame(stats, { count: 24, won: true, ms: 5000, rotate: true });
        expect(stats.turn[24].bestMs).toBe(5000);
        expect(stats.free[24].played).toBe(0);
        expect(normalizeStats({ free: {} }).turn).toEqual(emptyStats().turn);
    });

    it('対戦：回転ありでも、CPU が最後まで進め、記録から作り直せる', () => {
        const settings = { count: 12, minutes: 3, rotate: 'on' };
        const game = adapter.create({ seed: 4, settings });
        expect(game.rotate).toBe(true);
        let i = 0;
        while (adapter.cpu.step(game, { level: 'normal', random: () => ((i++ * 7) % 10) / 10 })) { /* 全部はめる */ }
        expect(game.won).toBe(true);
        expect(adapter.replay({ seed: 4, settings, log: adapter.logOf(game) }).won).toBe(true);
    });
});
