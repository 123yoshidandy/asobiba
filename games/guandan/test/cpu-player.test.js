import { describe, it, expect } from 'vitest';
import { chooseCommand, normalizeLevel, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

// 席0・2（flip なら 1・3）が a、ほかが b
function match(seed, a, b, flip) {
    const game = makeGame(seed, { cpu: true });
    for (let i = 0; i < 20000 && !game.isOver(); i++) {
        const seat = game.actors()[0];
        game.applyCommand(seat, chooseCommand(game, seat, PROFILES[seat % 2 === flip ? a : b]));
    }
    return game.winners[0] === flip;
}

const rate = (a, b) => {
    let wins = 0;
    for (let i = 0; i < 20; i++) wins += match(Math.floor(i / 2) + 1, a, b, i % 2);
    return wins / 20;
};

describe('CPU', () => {
    it('古い強さの名前を読み替える', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel(undefined)).toBe('normal');
    });

    it('つよい > ふつう > やさしい', () => {
        expect(rate('strong', 'normal')).toBeGreaterThanOrEqual(0.6);
        expect(rate('normal', 'easy')).toBeGreaterThanOrEqual(0.8);
    });

    it('ほかの人の手札を混ぜ直しても、手は変わらない', () => {
        const game = makeGame(11, { cpu: true });
        for (let i = 0; i < 60; i++) game.applyCommand(game.turn, chooseCommand(game, game.turn, PROFILES.strong));
        for (const level of Object.values(PROFILES)) {
            const seat = game.turn;
            const before = chooseCommand(game, seat, level);
            const others = [0, 1, 2, 3].filter(s => s !== seat);
            const pool = others.flatMap(s => game.players[s].hand).reverse();
            const saved = others.map(s => game.players[s].hand);
            others.forEach((s, i) => { game.players[s].hand = pool.splice(0, saved[i].length); });
            expect(chooseCommand(game, seat, level)).toEqual(before);
            others.forEach((s, i) => { game.players[s].hand = saved[i]; });
        }
    });
});
