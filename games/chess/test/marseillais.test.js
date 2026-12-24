import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { perft } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = (level = null) => [0, 1].map(i => ({ name: `P${i}`, isCPU: Boolean(level), cpuLevel: level }));
const newGame = () => new Game(players(), { variant: 'marseillais' });
const play = (game, moves) => moves.forEach(s => {
    expect(game.applyCommand(game.current, { type: 'move', from: s.slice(0, 2), to: s.slice(2) })).toBe(true);
});

describe('2手指し（マルセイユ）', () => {
    it('白の最初は1回だけで、あとは2回ずつ指す', () => {
        const game = newGame();
        play(game, ['e2e4', 'f7f5']);
        expect(game.current).toBe(1);
        expect(createGameView(game, 1).secondMove).toBe(true);
        play(game, ['g8f6']);
        expect(game.current).toBe(0);
        expect(game.history.map(h => h.turn)).toEqual([0, 1, 1]);
    });

    it('1回目で王手をかけたら交代する', () => {
        const game = newGame();
        play(game, ['e2e4', 'f7f6', 'a7a6', 'd1h5']);
        expect(game.inCheck()).toBe(true);
        expect(game.current).toBe(1);
    });

    it('アンパッサンは、直前の手番の2マス進みを、1回目にだけ取れる', () => {
        const game = newGame();
        play(game, ['e2e4', 'a7a6', 'a6a5', 'e4e5', 'a2a3', 'd7d5', 'a5a4']);
        const takes = () => game.moves().some(m => m.from === 'e5' && m.to === 'd6');
        expect(takes()).toBe(true);
        play(game, ['b1c3']);
        expect(takes()).toBe(false);
    });

    it('戻すと元の局面になる', () => {
        const game = newGame();
        play(game, ['e2e4', 'd7d5']);
        const state = () => [game.pos.hashLo, game.pos.hashHi, game.pos.turn, game.pos.second, game.pos.fen()].join();
        const before = state();
        expect(perft(game.pos, 3)).toBeGreaterThan(0);
        expect(state()).toBe(before);
    });

    it('CPU どうしの対局が進み、記録から同じ局面になる', () => {
        for (const level of ['easy', 'normal']) {
            const game = new Game(players(level), { variant: 'marseillais' });
            for (let i = 0; i < 30 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
            const { players: list, options, commands } = game.persist();
            expect(Game.replay(list, options, commands).pos.fen()).toBe(game.pos.fen());
        }
    });

    it('部屋の設定で作れる。勝ち方・霧・持ち駒とは一緒にできない', () => {
        const settings = definition.settings.validate({ variant: 'marseillais' }, { ...definition.settings.defaults(), fog: 'on' });
        expect(settings).toMatchObject({ variant: 'marseillais', fog: 'off' });
        const game = definition.create({ players: players(), settings, firstSeat: 0, now: 0 });
        expect(game.options).toEqual({ variant: 'marseillais' });
        expect(() => new Game(players(), { variant: 'marseillais', drops: true })).toThrow();
    });
});
