import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, setup, play, NO_RULES } from './helpers.js';

const rules = (key) => ({ ...NO_RULES, [key]: true });
const HANDS = [['7S', '7H', '3D', '4D', 'KC'], ['5S', '6S', '8D'], ['9C', 'QD'], ['JD', 'AD']];

describe('7渡し・10捨て・5飛び・9リバース・禁止上がり', () => {
    it('既定では、記録のルールに新しい項目を入れない', () => {
        expect(Object.keys(new Game(players(4), { seed: 1 }).options.rules)).toEqual(['revolution', 'eight', 'fall', 'stairs', 'bind', 'spade3', 'jback']);
    });

    it('7渡し：渡した札は、渡した人と受けた人だけに見える', () => {
        const game = makeGame(1, { rules: rules('give7') });
        setup(game, { hands: HANDS });
        expect(play(game, 0, ['7S', '7H'])).toBe(true);
        expect(play(game, 0, ['KC'])).toBe(false);
        expect(game.applyCommand(0, { type: 'pick', cards: ['3D'] })).toBe(false);
        expect(game.applyCommand(0, { type: 'pick', cards: ['3D', '4D'] })).toBe(true);
        expect(game.players[1].hand).toContain('3D');
        const hand7 = (seat) => createGameView(game, seat).events.find(e => e.type === 'hand7');
        expect(hand7(0).moves[0].cards).toEqual(['3D', '4D']);
        expect(hand7(1).moves[0].cards).toEqual(['3D', '4D']);
        expect(hand7(2).moves[0].cards).toBe(null);
        expect(hand7(null).moves[0].cards).toBe(null);
        expect(JSON.stringify([createGameView(game, 2), createGameView(game, null)])).not.toMatch(/"3D"|♦3/);
        expect(game.turn).toBe(1);
        // 渡し終えた出来事の状態に、値のない pending を残さない（保存から戻したビューと食い違う）
        expect('pending' in game.events.find(e => e.type === 'hand7').state).toBe(false);
    });

    it('10捨て：出した枚数だけ捨てる', () => {
        const game = makeGame(1, { rules: rules('throw10') });
        setup(game, { hands: [['TS', '3D', 'KC'], HANDS[1], HANDS[2], HANDS[3]] });
        expect(play(game, 0, ['TS'])).toBe(true);
        expect(game.applyCommand(0, { type: 'pick', cards: ['3D'] })).toBe(true);
        expect(game.players[0].hand).toEqual(['KC']);
        expect(game.played).toContain('3D');
    });

    it('5飛びと9リバース', () => {
        const skip = makeGame(1, { rules: rules('skip5') });
        setup(skip, { hands: [['5H', '3D'], HANDS[1], HANDS[2], HANDS[3]] });
        play(skip, 0, ['5H']);
        expect(skip.turn).toBe(2);
        const reverse = makeGame(1, { rules: rules('rev9') });
        setup(reverse, { hands: [['9H', '3D'], HANDS[1], HANDS[2], HANDS[3]] });
        play(reverse, 0, ['9H']);
        expect(reverse.turn).toBe(3);
    });

    it('禁止上がり：2で上がると最下位', () => {
        const game = makeGame(1, { rules: rules('ban') });
        setup(game, { hands: [['2H'], HANDS[1], HANDS[2], HANDS[3]] });
        play(game, 0, ['2H']);
        expect(game.players[0].place).toBe(3);
        expect(createGameView(game, 1).players[0].foul).toBe(true);
    });

    it('全部入りの CPU どうしで最後まで進み、札の数が保たれ、再現できる', () => {
        const all = { stairs: true, revolution: true, eight: true, fall: true, bind: true, spade3: true, jback: true, give7: true, throw10: true, skip5: true, rev9: true, ban: true };
        for (let seed = 1; seed <= 12; seed++) {
            const game = new Game(players(3 + seed % 3, true), { seed, rules: all });
            for (let i = 0; i < 3000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], PROFILES.strong)).toBe(true);
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).players.map(p => p.score)).toEqual(game.players.map(p => p.score));
        }
    });
});
