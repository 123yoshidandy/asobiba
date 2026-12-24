import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { evaluate, evaluateHand, bestHandCards, describeHand, SHORT_DECK, estimateEquity } from '../public/js/hand.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import definition from '../server/src/game-definition.js';
import { players } from './helpers.js';

const cards = (text) => text.split(' ');
const SHORT = { short: true };
const FOUR = { omaha: true };

describe('短い山札', () => {
    it('36枚で、フラッシュがフルハウスより強い', () => {
        expect(SHORT_DECK.length).toBe(36);
        const flush = evaluate(cards('AH JH 9H 8H 6H'), SHORT);
        const house = evaluate(cards('KS KH KD 7S 7H'), SHORT);
        expect(flush).toBeGreaterThan(house);
        expect(describeHand(flush)).toBe('フラッシュ（Aハイ）');
        expect(describeHand(house)).toBe('フルハウス（Kと7）');
    });

    it('A-6-7-8-9 は9ハイのストレート', () => {
        expect(describeHand(evaluate(cards('AS 6H 7D 8C 9S'), SHORT))).toBe('ストレート（9ハイ）');
        expect(describeHand(evaluate(cards('AS 6S 7S 8S 9S'), SHORT))).toBe('ストレートフラッシュ（9ハイ）');
        expect(describeHand(evaluate(cards('AS 6H 7D 8C 9S')))).toBe('ハイカード（A）');
    });
});

describe('手札4枚', () => {
    it('手札からちょうど2枚と、場の3枚で作る', () => {
        const hole = cards('AS 2H 3D 4C');
        const board = cards('KS QS JS TS 9D');
        // 手札のスペードは1枚だけなので、フラッシュにならない
        expect(describeHand(evaluateHand(hole, board, FOUR))).toBe('ハイカード（A）');
        const used = bestHandCards(cards('AH AD 7C 6C'), cards('AS AC 2D 5H 9S'), FOUR);
        expect(used.filter(c => ['AH', 'AD', '7C', '6C'].includes(c))).toHaveLength(2);
    });

    it('勝つ確率の見積もりは、0〜1', () => {
        const equity = estimateEquity({ hole: cards('AS AH KS KH'), board: [], opponents: 2, samples: 40, random: createRandom(1), ranges: [0.3, null], rules: { omaha: true, short: true } });
        expect(equity).toBeGreaterThan(0);
        expect(equity).toBeLessThanOrEqual(1);
    });
});

describe('遊び方の設定', () => {
    it('指定のない保存は、今までと同じ形', () => {
        const game = new Game(players(3), { seed: 1 });
        expect(game.persist().options.holeCards).toBeUndefined();
        expect(game.persist().options.shortDeck).toBeUndefined();
        expect(game.players[0].hole).toHaveLength(2);
    });

    it('自動の対局が終わりまで進み、記録から再現できる', () => {
        const game = new Game(players(6, true), { seed: 3, hands: 10, holeCards: 4, shortDeck: true });
        for (let i = 0; i < 3000 && !game.isOver(); i++) {
            const seat = cpuActors(game)[0];
            expect(runCpuStep(game, seat, PROFILES[['normal', 'strong'][seat % 2]])).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).winners).toEqual(game.winners);
    });

    it('部屋で選べる。ビューに、ほかの人の手札と山札はない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('setSettings', { settings: { holeCards: '4', deck: 'short' } });
        await a.send('start');
        const view = b.last('state').view;
        expect(view.holeCards).toBe(4);
        expect(view.shortDeck).toBe(true);
        expect(view.hand).toHaveLength(4);
        expect(JSON.stringify(view)).not.toContain('"hands":[[');
        expect(view.deck).toBeUndefined();
        const local = new Game(players(2), { seed: 1, holeCards: 4 });
        const seen = JSON.stringify(createGameView(local, 0));
        local.players[1].hole.forEach(card => expect(seen).not.toContain(`"${card}"`));
    });
});
