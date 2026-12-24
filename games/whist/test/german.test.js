import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import Game, { DECK } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { solveCards } from '../public/js/german-cpu.js';
import definition from '../server/src/game-definition.js';
import { playCards, snapshot } from './helpers.js';

const duel = (seed = 1, cpu = false) => new Game([{ name: 'A', isCPU: cpu }, { name: 'B', isCPU: cpu }], { seed, variant: 'german', target: 5 });

describe('ジャーマンホイスト', () => {
    it('13枚ずつ配り、山の一番上の札のスートが切り札', () => {
        const game = duel();
        expect(game.players.map(p => p.hand.length)).toEqual([13, 13]);
        expect(game.stock.length).toBe(26);
        expect(game.trump).toBe(game.stock[0][1]);
        expect(game.turn).toBe(0);
        expect(new Set([...game.stock, ...game.players.flatMap(p => p.hand)]).size).toBe(DECK.length);
    });

    it('前半は、勝った人が表向きの札を取り、負けた人は次の札を引く。トリックは数えない', () => {
        const game = duel(3);
        const [upcard, hidden] = game.stock;
        const lead = game.legalFor(0)[0];
        playCards(game, [lead]);
        playCards(game, [game.legalFor(1)[0]]);
        const winner = game.turn;
        expect(game.players[winner].hand).toContain(upcard);
        expect(game.players[1 - winner].hand).toContain(hidden);
        expect(game.shown[winner]).toEqual([upcard]);
        expect(game.teamTricks).toEqual([0, 0]);
        expect(game.stock.length).toBe(24);
    });

    it('どの強さでも最後まで進み、後半は13トリックで決まって、記録から再現できる', () => {
        for (const profile of Object.values(PROFILES)) {
            const game = duel(5, true);
            let steps = 0;
            while (!game.isOver() && steps++ < 5000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
            expect(game.isOver()).toBe(true);
            expect(game.winners.length).toBe(1);
            const saved = game.persist();
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });

    it('ビューには、相手の手札と山の伏せた札を入れない', () => {
        const game = duel(9);
        const text = JSON.stringify(createGameView(game, 0));
        [...game.players[1].hand, ...game.stock.slice(1)].forEach(card => expect(text.includes(`"${card}"`)).toBe(false));
    });

    it('読みきり：取れるトリックの数', () => {
        expect(solveCards({ mine: ['AS', '2D'], theirs: ['KS', '3D'], trump: 'H', trick: [], legal: ['AS', '2D'] })).toEqual([1, 1]);
    });

    it('4人の組戦の保存には variant を持たない', () => {
        const game = new Game(Array.from({ length: 4 }, (_, i) => ({ name: `P${i}` })), { seed: 1 });
        expect(game.options).toEqual({ seed: 1, target: 7 });
    });

    it('部屋は2人で始められる。4人の組戦を2人では始めない', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        expect(a.last('error')?.code).toBe('cannot_start');
        await a.send('setSettings', { settings: { variant: 'german' } });
        await a.send('start');
        expect(a.last('lobby').status).toBe('playing');
        expect(a.last('state').view.stockCount).toBe(26);
    });
});
