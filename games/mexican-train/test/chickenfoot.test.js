import { describe, it, expect } from 'vitest';
import Game, { CHICKEN, TILES } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { decide, runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { players, playToEnd, setup } from './helpers.js';

const make = (seed = 1, count = 4) => new Game(players(count), { seed, variant: CHICKEN });
const play = (game, tile, train) => game.applyCommand(game.turn, { type: 'play', tile, train });

describe('チキンフット', () => {
    it('4本の枝から始まり、1枚目がそろうまで2枚目は置けない', () => {
        const game = make();
        expect(game.trains.map(t => t.id)).toEqual(['a1', 'a2', 'a3', 'a4']);
        game.players.forEach(p => { p.hand = ['1-12', '2-12', '1-2']; });
        expect(game.legalFor(game.turn).moves.map(m => m.train)).toEqual(['a1', 'a1']);
        expect(play(game, '1-12', 'a1')).toBe(true);
        expect(game.legalFor(game.turn).moves.every(m => m.train === 'a2')).toBe(true);
    });

    it('ぞろ目は3枚受けると、3本の枝に分かれる', () => {
        const game = make(2, 2);
        game.players[0].hand = ['5-5', '1-5', '3-5', '7-8'];
        game.players[1].hand = ['2-5', '9-9', '10-11', '8-8'];
        game.boneyard = [];
        game.trains.forEach((t, i) => { t.tiles = [{ tile: `${i}-12`, a: 12, b: i === 0 ? 5 : i }]; t.end = i === 0 ? 5 : i; });
        game.turn = 0;
        expect(play(game, '5-5', 'a1')).toBe(true);
        expect([game.openDouble, game.turn]).toEqual(['a1', 1]);
        expect(play(game, '2-5', 'a1')).toBe(true);
        expect(play(game, '1-5', 'a1')).toBe(true);
        expect(createGameView(game, 1).toes).toBe(1);
        game.turn = 0;
        expect(play(game, '3-5', 'a1')).toBe(true);
        expect(game.openDouble).toBe(null);
        expect(game.trains.map(t => t.id)).toEqual(['a5', 'a6', 'a7', 'a2', 'a3', 'a4']);
        expect(game.buried).toEqual(['0-12', '5-5']);
    });

    it('CPU は、ほかの人の手札と山札を混ぜ直しても同じ手を選ぶ', () => {
        const game = make(5, 3);
        for (let i = 0; i < 40 && !game.isOver(); i++) {
            const seat = game.turn;
            const choose = () => decide(createGameView(game, seat), createRandom(i), PROFILES.strong);
            const before = choose();
            const saved = [game.players.map(p => p.hand), game.boneyard];
            const hidden = [...game.boneyard, ...game.players.flatMap(p => (p.id === seat ? [] : p.hand))].sort((a, b) => TILES.indexOf(b) - TILES.indexOf(a));
            game.players.forEach(p => { if (p.id !== seat) p.hand = hidden.splice(0, p.hand.length); });
            game.boneyard = hidden;
            expect(choose()).toEqual(before);
            game.players.forEach((p, k) => { p.hand = saved[0][k]; });
            game.boneyard = saved[1];
            game.players[seat].isCPU = true;
            runCpuStep(game, seat);
        }
    });

    it.each(['easy', 'normal', 'strong'])('%s どうしで終局まで進み、記録から再現できる', (level) => {
        const game = playToEnd(make(9, 3), [level, level, level]);
        expect(game.isOver()).toBe(true);
        expect(Game.replay(players(3), game.options, game.commands).players.map(p => p.total)).toEqual(game.players.map(p => p.total));
    });

    it('ルールを指定しなければ、メキシカン・トレインのまま', () => {
        const game = new Game(players(4), { seed: 1 });
        expect(game.options).toEqual({ seed: 1, rounds: 1 });
        setup(game);
        expect(createGameView(game, 0).variant).toBeUndefined();
    });
});
