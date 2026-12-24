import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { Position, SMALL_BOARDS, perft } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { newGame, players, play, snapshot } from './helpers.js';

const autoplay = (game) => {
    for (let i = 0; i < 400 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
    expect(game.isOver()).toBe(true);
    const saved = game.persist();
    expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
};

describe('小さい盤', () => {
    it('並びと、2マス進み・キャスリングのないこと', () => {
        const five = newGame([false, false], { variant: 'gardner' });
        expect(five.pos.fen()).toBe(SMALL_BOARDS.gardner.fen);
        // ポーン5手とナイト2手
        expect(perft(new Position(SMALL_BOARDS.gardner.fen), 1)).toBe(7);
        expect(perft(new Position(SMALL_BOARDS.losalamos.fen), 1)).toBe(10);
        expect(createGameView(five, 0).size).toBe(5);
    });

    it('最後の段で成る。6×6 はビショップに成れない', () => {
        const game = newGame([false, false], { variant: 'losalamos', fen: '5k/P5/6/6/6/K5 w - - 0 1' });
        expect(game.moves().filter(m => m.from === 'a5').map(m => m.promo).sort()).toEqual(['n', 'q', 'r']);
        play(game, 'a5a6q');
        expect(game.history[0].uci).toBe('a5a6q');
    });

    it('王を中央へは選べない。部屋では、あとから選んだほうを残す', () => {
        expect(() => newGame([false, false], { variant: 'gardner', goal: 'hill' })).toThrow();
        const hill = definition.settings.validate({ goal: 'hill' }, definition.settings.defaults());
        const small = definition.settings.validate({ variant: 'gardner' }, hill);
        expect([small.variant, small.goal]).toEqual(['gardner', 'standard']);
        const back = definition.settings.validate({ goal: 'hill' }, small);
        expect([back.variant, back.goal]).toEqual(['standard', 'hill']);
    });

    it('CPU の3段階と、ほかの遊び方との組み合わせで最後まで進む', () => {
        for (const variant of ['gardner', 'losalamos']) {
            for (const level of ['easy', 'normal', 'strong']) autoplay(new Game(players([true, true], level), { variant }));
            for (const options of [{ drops: true }, { fog: true }, { goal: 'anti' }, { goal: 'threecheck' }]) autoplay(new Game(players([true, true]), { variant, ...options }));
        }
    }, 120000);
});
