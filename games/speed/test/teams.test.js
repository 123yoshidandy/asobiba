import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import Game from '../public/js/game.js';
import { runUntil, suggest } from '../public/js/cpu-player.js';
import { card } from './helpers.js';

const players = (cpu = false) => ['a', 'b', 'c', 'd'].map(name => ({ name, isCPU: cpu }));

// 台札の一番上と、席ごとの場札を決める（山札は1枚ずつ）
function field(tops, tableau) {
    const game = new Game(players(), { seed: 1 });
    game.piles = tops.map(top => [top]);
    game.players.forEach((player, seat) => {
        player.tableau = Array.from({ length: 4 }, (_, i) => tableau[seat]?.[i] ?? null);
        player.stock = [card(1, seat)];
    });
    return game;
}

describe('4人（2組）', () => {
    it('組の色の26枚を2人で分ける。ジョーカーありは14枚と13枚', () => {
        const game = new Game(players(), { seed: 3 });
        expect(game.players.map(p => game.cardsLeft(p.seat))).toEqual([13, 13, 13, 13]);
        expect([game.teamLeft(0), game.teamLeft(1)]).toEqual([26, 26]);
        const joker = new Game(players(), { seed: 3, joker: true });
        expect(joker.players.map(p => joker.cardsLeft(p.seat))).toEqual([14, 14, 13, 13]);
    });

    it('味方の場札は出せて、持ち主の山札から補う。相手の組の場札は出せない。記録から再現できる', () => {
        const game = field([card(5), card(10)], [[card(2)], [card(6)], [card(6, 1)], [card(2, 1)]]);
        expect(game.applyCommand(0, { type: 'play', slot: 0, pile: 0, owner: 1, t: 5 })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', slot: 0, pile: 0, owner: 2, card: card(9), t: 5 })).toBe(false);
        expect(game.lastError).toBe('間に合いませんでした');
        expect(game.applyCommand(0, { type: 'play', slot: 0, pile: 0, owner: 2, card: card(6, 1), t: 5 })).toBe(true);
        expect(game.commands[0]).toEqual({ seat: 0, type: 'play', slot: 0, pile: 0, owner: 2, t: 5 });
        expect(game.players[2].tableau[0]).toBe(card(1, 2));
        expect(game.events.at(-1)).toMatchObject({ seat: 2, by: 0 });
    });

    it('自分の場札がなくても味方の場札が出せれば、それを答える', () => {
        const game = field([card(5), card(10)], [[card(2)], [card(2)], [card(6)], [card(2)]]);
        expect(game.stuck()).toBe(false);
        expect(suggest(game, 0)).toEqual({ type: 'play', slot: 0, pile: 0, owner: 2 });
    });

    it('CPU だけで終局まで進み、勝った組の2人が勝者になる', () => {
        for (let seed = 1; seed <= 10; seed++) {
            const game = new Game(players(true), { seed, joker: seed % 2 === 0 });
            runUntil(game, Infinity, 5000);
            expect(game.isOver).toBe(true);
            expect([2, 4]).toContain(game.result.winners.length);
            expect(game.result.winners.every(seat => game.teamLeft(seat % 2) === 0)).toBe(true);
            const replay = Game.replay(players(true), { seed, joker: seed % 2 === 0 }, game.commands);
            expect(replay.result).toEqual(game.result);
        }
    });

    it('オンライン：設定を4人にすると4人でだけ始められ、退出は CPU が引き継ぐ', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('setSettings', { settings: { teams: 'on' } });
        expect(a.last('lobby').leaveEffect).toBe('cpu');
        await a.send('start');
        expect(a.last('error').code).toBe('cannot_start');
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('start');
        expect(a.last('state').view.players).toHaveLength(4);
    });
});
