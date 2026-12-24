import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { Position, perft, KYOTO_BASE, FU, HI, GI, SENTE } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = (level = null) => [0, 1].map(i => ({ name: `P${i}`, isCPU: Boolean(level), cpuLevel: level }));

describe('京都将棋', () => {
    it('指すたびに裏返り、戻すと元の局面になる', () => {
        const pos = Position.kyoto();
        const before = pos.toSfen();
        for (const m of pos.legalMoves()) {
            const type = pos.board[m & 127] & 15;
            pos.make(m);
            if (type !== 8) expect(pos.board[(m >> 7) & 127] & 15).not.toBe(type);
            pos.unmake(m);
            expect(pos.toSfen()).toBe(before);
        }
        expect(perft(pos, 3)).toBeGreaterThan(0);
        expect(pos.toSfen()).toBe(before);
    });

    it('持ち駒はどちらの面でも打てて、打つと組の持ち駒が減る', () => {
        const pos = Position.fromSfen('2k2/5/5/5/2K2 b PS');
        pos.kyoto = true;
        const drops = pos.legalMoves().filter(m => (m & 127) > 80).map(m => (m & 127) - 80);
        expect([...new Set(drops)].sort((a, b) => a - b)).toEqual([FU, GI, 6, HI]);
        const m = pos.legalMoves().find(x => (x & 127) === 80 + HI);
        pos.make(m);
        expect(pos.hands[SENTE][KYOTO_BASE[HI]]).toBe(0);
        pos.unmake(m);
        expect(pos.hands[SENTE][FU]).toBe(1);
    });

    it('CPU どうしの対局が進み、記録から同じ局面になる。成りはない', () => {
        for (const level of ['easy', 'strong']) {
            const game = new Game(players(level), { variant: 'kyoto' });
            for (let i = 0; i < 40 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
            const { players: list, options, commands } = game.persist();
            expect(Game.replay(list, options, commands).pos.toSfen()).toBe(game.pos.toSfen());
            expect(createGameView(game, 0).variant).toBe('kyoto');
            expect(game.logs.some(text => text.includes('成'))).toBe(false);
        }
    });

    it('部屋の設定で作れる。駒落ちと配置のランダムは使わない', () => {
        const game = definition.create({ players: players(), settings: { kind: 'kyoto', handicap: 'rook', layout: 'random' }, firstSeat: 0, now: 0 });
        expect(game.options).toEqual({ variant: 'kyoto' });
        expect(() => new Game(players(), { variant: 'kyoto', handicap: 'rook', upper: 1 })).toThrow();
    });
});
