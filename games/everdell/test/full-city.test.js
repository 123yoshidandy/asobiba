import { describe, it, expect } from 'vitest';
import { makeGame, addCity, setup, act } from './helpers.js';

// 街を15枠にして、手番の人に札を1枚持たせる
function full(extra, hand) {
    const game = makeGame(2, 2);
    const seat = game.turn;
    const p = game.players[seat];
    const cards = addCity(game, seat, ...extra);
    while (game.slotsUsed(p) < 15) addCity(game, seat, 'farm');
    setup(game, { res: { [seat]: { twig: 9, resin: 9, pebble: 9, berry: 9 } }, hand: { [seat]: [hand] } });
    expect(game.slotsUsed(p)).toBe(15);
    return { game, seat, p, cards, methods: () => game.methodsFor(p, hand).map(m => m.method) };
}
const play = (method) => ({ type: 'play', source: 'hand', index: 0, method });

describe('街がいっぱいのときの出し方', () => {
    it('クレーンと宿の主人は、自分が出て空いた枠に置ける', () => {
        for (const [host, id] of [['crane', 'mine'], ['innkeeper', 'wanderer'], ['innkeeper', 'postalPigeon']]) {
            const { game, seat, p, methods } = full([host], id);
            expect(methods()).toContain(host);
            act(game, seat, play(host));
            expect(p.city.some(c => c.id === host)).toBe(false);
            expect(game.slotsUsed(p)).toBeLessThanOrEqual(15);
        }
    });

    it('地下牢は、入れると枠が空く住民を選ぶ（放浪者や夫婦の片方では空かない）', () => {
        const { game, seat, p, cards, methods } = full(['dungeon', 'wanderer', 'husband', 'wife', 'historian'], 'mine');
        expect(methods()).toEqual(['dungeon']);
        act(game, seat, play('dungeon'));
        expect(p.city).not.toContain(cards[4]);
        expect(game.slotsUsed(p)).toBe(15);
    });
});
