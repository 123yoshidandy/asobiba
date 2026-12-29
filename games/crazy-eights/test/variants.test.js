import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isCPU: true }));
const playAll = (game, level) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 5000) runCpuStep(game, cpuActors(game)[0], PROFILES[level]);
    return game;
};
// 手番の席の手札と場の札を決めた状態を作る
const rigged = (options, hand) => {
    const game = new Game(players(3), { seed: 1, ...options });
    game.players[game.turn].hand = [...hand];
    game.discardPile = ['5S'];
    game.suit = 'S';
    return game;
};

describe('重ねて出す・手札の交換', () => {
    it.each(['easy', 'normal', 'strong'])('%s の CPU で最後まで進み、記録から再現できる', (level) => {
        for (let seed = 1; seed <= 5; seed++) {
            const game = playAll(new Game(players(4), { seed, stack: true, swap: true }), level);
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(Game.replay(saved.players, saved.options, saved.commands).totals).toEqual(game.totals);
        }
    });

    it('同じ数字は重ねて出せて、最後の札が場の札になる。なしなら断る', () => {
        const game = rigged({ stack: true }, ['5H', '5D', '2C']);
        const seat = game.turn;
        expect(game.applyCommand(seat, { type: 'play', card: '5H', more: ['2C'] })).toBe(false);
        expect(game.applyCommand(seat, { type: 'play', card: '5H', more: ['5D'] })).toBe(true);
        expect([game.top, game.suit, game.players[seat].hand]).toEqual(['5D', 'D', ['2C']]);
        const plain = rigged({}, ['5H', '5D', '2C']);
        expect(plain.applyCommand(plain.turn, { type: 'play', card: '5H', more: ['5D'] })).toBe(false);
    });

    it('7は選んだ相手と交換し、10は次の席へ回す', () => {
        const game = rigged({ swap: true }, ['7S', '2C']);
        const seat = game.turn;
        const target = (seat + 2) % 3;
        const theirs = [...game.players[target].hand];
        expect(game.applyCommand(seat, { type: 'play', card: '7S' })).toBe(false);
        expect(game.applyCommand(seat, { type: 'play', card: '7S', target })).toBe(true);
        expect(game.players[seat].hand).toEqual(theirs);
        expect(game.players[target].hand).toEqual(['2C']);

        const turning = rigged({ swap: true }, ['TS', '2C']);
        const from = turning.turn;
        expect(turning.applyCommand(from, { type: 'play', card: 'TS' })).toBe(true);
        expect(turning.players[(from + 1) % 3].hand).toEqual(['2C']);
    });

    it('交換の出来事とビューに、ほかの人の手札は入らない', () => {
        const game = rigged({ swap: true }, ['7S', '2C']);
        const seat = game.turn;
        game.applyCommand(seat, { type: 'play', card: '7S', target: (seat + 1) % 3 });
        const watcher = createGameView(game, (seat + 2) % 3);
        expect(watcher.events.find(e => e.type === 'exchange').hand).toEqual(watcher.hand);
        expect(createGameView(game, null).events.every(e => e.hand.length === 0 && !e.hands)).toBe(true);
    });

    it('設定のない保存は、今までの決まり', () => {
        const game = new Game(players(2), { seed: 1 });
        expect(game.options.stack).toBeUndefined();
        expect(game.publicState().swap).toBeUndefined();
    });
});

describe('重ね・交換があるときの、つよいの読み', () => {
    it('ほかの人の手札の中身と山札の並びで、手が変わらず、出せる手を選ぶ', () => {
        for (const options of [{ stack: true }, { swap: true }, { stack: true, swap: true }]) {
            const game = new Game([0, 1, 2].map(i => ({ name: `c${i}`, isCPU: true })), { seed: 6, rounds: 1, ...options });
            for (let i = 0; i < 8 && !game.isOver(); i++) {
                const seat = game.turn;
                const before = chooseCpuCommand(game, seat, PROFILES.strong);
                const others = game.players.filter(p => p.id !== seat);
                const kept = others.map(p => p.hand);
                const pile = game.drawPile;
                const pool = [...pile, ...others.flatMap(p => p.hand)].reverse();
                others.forEach(p => { p.hand = pool.splice(0, p.hand.length); });
                game.drawPile = pool;
                expect(chooseCpuCommand(game, seat, PROFILES.strong)).toEqual(before);
                others.forEach((p, k) => { p.hand = kept[k]; });
                game.drawPile = pile;
                expect(game.applyCommand(seat, before)).toBe(true);
            }
        }
    });
});
