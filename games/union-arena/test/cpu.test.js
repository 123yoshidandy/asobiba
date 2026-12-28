import { describe, it, expect } from 'vitest';
import Match from '../public/js/match.js';
import { suggest, chooseAction } from '../public/js/cpu-player.js';
import { DATA } from './fixtures.js';

const newMatch = (seed, deckIds = ['test-a', 'test-b']) => new Match([{ name: 'a' }, { name: 'b' }], { seed, deckIds, first: 0 }, DATA);
const playOut = (match, levels) => {
    for (let i = 0; !match.isOver() && i < 3000; i++) {
        const seat = match.actor();
        expect(match.applyCommand(seat, suggest(match, seat, levels[seat]))).toBe(true);
    }
    return match;
};

describe('CPU', () => {
    it('どの強さ・デッキの組でも終わり、記録から再現できる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            for (const deckIds of [['test-a', 'test-a'], ['test-a', 'test-b'], ['test-b', 'test-b']]) {
                const match = playOut(newMatch(3, deckIds), [level, level]);
                expect(match.isOver()).toBe(true);
                expect(Match.replay(match.persist(), DATA).state).toEqual(match.state);
            }
        }
    });
    it('相手の手札や山札が違っても、同じ手を選ぶ', () => {
        const match = newMatch(1);
        const before = chooseAction(match.view(0), DATA.cards, 'strong');
        match.state.players[1].hand.reverse();
        match.state.players[1].deck.reverse();
        match.state.players[0].deck.reverse();
        expect(chooseAction(match.view(0), DATA.cards, 'strong')).toEqual(before);
    });
});

describe('ヒント', () => {
    it('手番の席にだけ、打てる手を返す', () => {
        const match = newMatch(2);
        expect(suggest(match, 1)).toBeNull();
        expect(match.applyCommand(0, suggest(match, 0))).toBe(true);
    });
});
