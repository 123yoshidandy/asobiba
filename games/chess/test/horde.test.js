import { describe, it, expect } from 'vitest';
import Game, { ruleConflict } from '../public/js/game.js';
import { HORDE_FEN } from '../public/js/rules.js';
import { decide } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import definition from '../server/src/game-definition.js';

const players = () => [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];

describe('ポーンの大軍', () => {
    it('白はキングとポーン32個、黒はふつうの軍で始まり、記録から再現できる', () => {
        const game = new Game(players(), { variant: 'horde' });
        expect(game.pos.fen()).toBe(HORDE_FEN);
        const placement = HORDE_FEN.split(' ')[0];
        expect(placement.split('P').length - 1).toBe(32);
        expect(game.options).toEqual({ variant: 'horde' });
        for (let i = 0; i < 6 && !game.isOver(); i++) expect(game.applyCommand(game.current, decide(createGameView(game, game.current), 'easy'))).toBe(true);
        expect(Game.replay(game.players, game.options, game.commands).pos.fen()).toBe(game.pos.fen());
    });

    it('勝ち方・霧・持ち駒・駒落ちは一緒に選べない', () => {
        for (const extra of [{ goal: 'threecheck' }, { fog: true }, { drops: true }, { handicap: 'knight', handicapSeat: 0 }]) {
            expect(ruleConflict({ variant: 'horde', ...extra })).not.toBe('');
            expect(() => new Game(players(), { variant: 'horde', ...extra })).toThrow();
        }
    });

    it('オンラインは大軍を持つ側を選べて、あとから選んだ遊び方が残る', () => {
        const { settings } = definition;
        const horde = settings.validate({ variant: 'horde' }, settings.validate({ fog: 'on' }, settings.defaults()));
        expect([horde.variant, horde.fog]).toEqual(['horde', 'off']);
        const fog = settings.validate({ fog: 'on' }, horde);
        expect([fog.variant, fog.fog]).toEqual(['standard', 'on']);
        const create = (army) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: { variant: 'horde', army }, firstSeat: 0, now: 0 });
        expect(create('guest').options.whiteSeat).toBe(1);
        expect(create('host').options.whiteSeat).toBeUndefined();
    });
});
