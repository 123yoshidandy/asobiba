import { test, expect } from 'vitest';
import Game, { DECK, payment } from '../public/js/game.js';
import { LORDS, lordById } from '../public/js/lords.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame } from './helpers.js';

test('仲間は68枚、人物は24人で、4人が並ぶ', () => {
    expect(DECK).toHaveLength(68);
    expect(LORDS).toHaveLength(24);
    expect(makeGame(1, 4).market).toHaveLength(4);
});

test('払い方は、部族の数がちょうどで、人物の部族を含む。足りない分は真珠', () => {
    const lord = { cost: 7, kinds: 2, tribe: 1, power: null };
    const player = { lords: [], pearls: 1, hand: [{ t: 0, v: 3 }, { t: 1, v: 3 }, { t: 2, v: 5 }] };
    const pay = payment(player, lord);
    expect(pay.cards.map(i => player.hand[i].t)).toContain(1);
    expect(new Set(pay.cards.map(i => player.hand[i].t)).size).toBe(2);
    expect(payment({ ...player, hand: [{ t: 0, v: 5 }, { t: 2, v: 5 }] }, lord)).toBeNull();
});

test('探って流した札は評定の場に残り、引き取れる', () => {
    const game = makeGame(2, 2);
    const seat = game.turn;
    game.deck.push({ t: 2, v: 1 }, { t: 0, v: 1 });
    game.applyCommand(seat, { type: 'dive' });
    while (game.phase === 'offer') game.applyCommand(game.actors()[0], { type: 'pass' });
    game.applyCommand(seat, { type: 'dive' });
    expect(game.council[0]).toHaveLength(1);
    while (game.phase === 'offer') game.applyCommand(game.actors()[0], { type: 'pass' });
    game.applyCommand(seat, { type: 'take' });
    const next = game.turn;
    expect(game.applyCommand(next, { type: 'council', tribe: 0 })).toBe(true);
    expect(game.players[next].hand).toEqual([{ t: 0, v: 1 }]);
});

test('買うと真珠は探った人に渡る', () => {
    const game = makeGame(3, 3);
    const seat = game.turn;
    game.deck.push({ t: 1, v: 2 }, { t: 3, v: 5 });
    game.applyCommand(seat, { type: 'dive' });
    const buyer = game.actors()[0];
    expect(buyer).not.toBe(seat);
    game.applyCommand(buyer, { type: 'buy' });
    expect(game.players[buyer].pearls).toBe(1);
    expect(game.players[seat].pearls).toBe(3);
    expect(game.dive.count).toBe(2);
});

test('招くと仲間を払い、並びが補われる', () => {
    const game = makeGame(4, 2);
    const seat = game.turn;
    const lord = lordById(game.market[0]);
    game.players[seat].hand = [0, 1, 2, 3].flatMap(t => [{ t, v: 5 }, { t, v: 5 }, { t, v: 4 }]);
    expect(game.applyCommand(seat, { type: 'recruit', id: lord.id })).toBe(true);
    expect(game.players[seat].lords).toEqual([lord.id]);
    expect(game.market).toHaveLength(4);
});

test('ビューに山札の並びとシードは入らない', () => {
    const view = createGameView(makeGame(5, 3), 0);
    for (const key of ['deck', 'lordDeck', 'seed', 'discard']) expect(view[key]).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain('seed');
});

test('記録から同じ局面を再現できる', () => {
    const game = makeGame(6, 2);
    game.applyCommand(game.turn, { type: 'dive' });
    const saved = JSON.parse(JSON.stringify(game.persist()));
    const back = Game.replay(saved.players, saved.options, saved.commands);
    expect(back.dive).toEqual(game.dive);
});
