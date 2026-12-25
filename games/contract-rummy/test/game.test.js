import { describe, it, expect } from 'vitest';
import Game, { CONTRACTS, makeDeck, meldShape, layoffEnds, handPoints, runShapes, contiguous } from '../public/js/game.js';
import { findContracts, analyze } from '../public/js/contract.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, isCPU: true }));
const play = (game, level = 'normal') => {
    for (let i = 0; i < 20000 && !game.isOver(); i++) runCpuStep(game, game.actor(), PROFILES[level]);
    return game;
};

describe('組の決まり', () => {
    it('3枚組と4枚続きを見分け、ジョーカーは本物の枚数まで', () => {
        expect(meldShape(['7S0', '7S1', '7D0']).type).toBe('set');
        expect(meldShape(['4D0', '5D0', 'X0', '7D0']).type).toBe('run');
        expect(meldShape(['JS0', 'QS0', 'KS0', 'AS0']).low).toBe(11);
        expect(meldShape(['QS0', 'KS0', 'AS0', '2S0'])).toBeNull();
        expect(meldShape(['4D0', '5D0', '6D0'])).toBeNull();
        expect(meldShape(['3C0', 'X0', 'X1'])).toBeNull();
    });

    it('場の組に足せる向き', () => {
        const run = meldShape(['3S0', '4S0', '5S0', '6S0']);
        expect(layoffEnds(run, '7S0')).toEqual(['high']);
        expect(layoffEnds(run, '2S0')).toEqual(['low']);
        expect(layoffEnds(run, '9S0')).toEqual([]);
    });

    it('点と山札の枚数', () => {
        expect(handPoints(['AH0', 'KD0', '7C0', 'X0'])).toBe(47);
        expect(makeDeck(2)).toHaveLength(106);
        expect(makeDeck(4)).toHaveLength(107);
    });
});

describe('課題', () => {
    it('手札から課題の組を見つけ、足りない枚数を数える', () => {
        const hand = ['7S0', '7H0', '7D0', '9S0', '9H0', '9D0', '2C0', '4C0', 'JD0', 'KH0'];
        const [groups] = findContracts(hand, 1);
        expect(groups).toHaveLength(2);
        expect(analyze(['7S0', '7H0', '2C0', '4C0', '9D0', 'JD0', 'KH0'], 1).miss).toBeGreaterThan(0);
    });

    it('同じマークの続きを、隣り合わせにしない', () => {
        const hand = ['3H0', '4H0', '5H0', '6H0', '7H0', '8H0', '9H0', 'X0', 'KS0', '2C0'];
        for (const groups of findContracts(hand, 3)) {
            const [a, b] = groups.map(g => runShapes(g));
            expect(a.some(x => b.some(y => !contiguous(x, y)))).toBe(true);
        }
    });

    it('最後の回は、手札を全部使う', () => {
        const hand = ['AS0', '2S0', '3S0', '4S0', '5H0', '6H0', '7H0', '8H0', '9C0', 'TC0', 'JC0', 'QC0', 'KC0'];
        const [groups] = findContracts(hand, 7);
        expect(groups.flat()).toHaveLength(13);
        expect(findContracts([...hand, '2D0'], 7)).toEqual([]);
    });
});

describe('進行', () => {
    it('どの人数でも、7回の課題を最後まで遊べる', () => {
        for (const n of [2, 3, 4]) {
            const game = play(new Game(players(n), { seed: 40 + n }));
            expect(game.isOver()).toBe(true);
            expect(game.round).toBe(CONTRACTS.length);
            const low = Math.min(...game.players.map(p => p.score));
            expect(game.winners).toEqual(game.players.filter(p => p.score === low).map(p => p.id));
        }
    });

    it('断った操作は、状態を変えない', () => {
        const game = new Game(players(3), { seed: 1 });
        const before = JSON.stringify(game.publicState());
        expect(game.applyCommand(game.turn, { type: 'discard', card: game.players[game.turn].hand[0] })).toBe(false);
        expect(game.applyCommand((game.turn + 1) % 3, { type: 'draw', from: 'stock' })).toBe(false);
        expect(JSON.stringify(game.publicState())).toBe(before);
        expect(game.commands).toHaveLength(0);
    });

    it('山札から引くと、ほかの人が順に買える', () => {
        const game = new Game(players(3), { seed: 2 });
        const turn = game.turn;
        game.applyCommand(turn, { type: 'draw', from: 'stock' });
        expect(game.phase).toBe('buy');
        const buyer = game.actor();
        expect(buyer).toBe((turn + 1) % 3);
        const count = game.players[buyer].hand.length;
        expect(game.applyCommand(buyer, { type: 'buy' })).toBe(true);
        expect(game.players[buyer].hand).toHaveLength(count + 2);
        expect(game.phase).toBe('play');
    });
});

describe('隠す情報', () => {
    it('ビューには、ほかの人の手札と山札がない', () => {
        const game = new Game(players(3), { seed: 3 });
        for (let i = 0; i < 30; i++) runCpuStep(game, game.actor(), PROFILES.normal);
        const text = JSON.stringify(createGameView(game, 0));
        const hidden = [...game.players[1].hand, ...game.players[2].hand, ...game.stock].filter(c => !game.players[1].known.includes(c) && !game.players[2].known.includes(c));
        for (const card of hidden) expect(text).not.toContain(`"${card}"`);
    });
});

describe('記録からの再現', () => {
    it('同じ局面になる', () => {
        const game = play(new Game(players(4), { seed: 4 }));
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).publicState()).toEqual(game.publicState());
    });
});
