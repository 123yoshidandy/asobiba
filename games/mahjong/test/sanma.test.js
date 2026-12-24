import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import Game, { SANMA_START_SCORE } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, suggest } from '../public/js/cpu-player.js';
import { kindOf, parseTiles, doraFromIndicator, NORTH, SANMA_ABSENT } from '../public/js/tiles.js';
import { payments, evaluateWin } from '../public/js/scoring.js';
import definition from '../server/src/game-definition.js';

const players = (cpu = true) => ['A', 'B', 'C'].map(name => ({ name, isCPU: cpu }));
const make = (options = {}) => new Game(players(), { seed: 1, sanma: true, ...options });
const tiles = (game) => [...game.h.hands.flat(), ...game.h.wall, ...game.h.dead, ...game.h.nuki.flat()];

describe('3人打ち', () => {
    it('萬子の2〜8を抜いた108枚で、王牌18枚・35,000点で始める', () => {
        const game = make();
        expect(tiles(game)).toHaveLength(108);
        expect(tiles(game).some(id => SANMA_ABSENT.includes(kindOf(id)))).toBe(false);
        expect(game.h.dead).toHaveLength(18);
        expect(game.players.map(p => p.score)).toEqual([SANMA_START_SCORE, SANMA_START_SCORE, SANMA_START_SCORE]);
        expect([0, 1, 2].map(seat => game.seatWind(seat)).sort()).toEqual([27, 28, 29]);
        expect(() => new Game(players(), { seed: 1 })).toThrow();
    });

    it('北は抜いて、嶺上牌をツモる。ドラは増えない', () => {
        let game;
        for (let seed = 1; seed < 500; seed++) {
            game = make({ seed });
            if (game.h.hands[game.dealer].some(id => kindOf(id) === NORTH)) break;
        }
        const seat = game.dealer;
        expect(game.turnOptions(seat).nuki).toBe(true);
        expect(game.applyCommand(seat, { type: 'nuki' })).toBe(true);
        expect(game.h.nuki[seat]).toHaveLength(1);
        expect(game.h.hands[seat]).toHaveLength(14);
        expect(game.h.doraCount).toBe(1);
        expect(game.h.dead).toHaveLength(18);
        const view = createGameView(game, (seat + 1) % 3);
        expect(view.players[seat].nuki).toHaveLength(1);
        expect(view.players[seat].hand).toBe(null);
        expect(JSON.stringify(view)).not.toContain('"wall"');
    });

    it('ツモの払いは2人から。ドラ表示の 1萬の次は 9萬', () => {
        expect(payments(2000, { dealer: false, tsumo: true, sanma: true })).toEqual({ dealer: 4000, child: 2000, total: 6000 });
        expect(payments(2000, { dealer: true, tsumo: true, sanma: true }).total).toBe(8000);
        expect(doraFromIndicator(0, true)).toBe(8);
        expect(doraFromIndicator(0)).toBe(1);
    });

    it('抜いた北は、1枚1翻のドラ（役ではない）', () => {
        const used = new Set();
        const hand = parseTiles('234p567p345s678s22p', used);
        const nukiTiles = parseTiles('44z', used);
        const base = { hand, melds: [], winTile: hand[0], tsumo: true, seatWind: 27, roundWind: 27, riichi: 0, doraIndicators: [], sanma: true };
        const plain = evaluateWin(base);
        const win = evaluateWin({ ...base, nukiTiles });
        expect(win.han).toBe(plain.han + 2);
        expect(win.yaku).toContainEqual({ name: '抜きドラ', han: 2 });
    });

    it('CPU の自動対局が終局まで進み、点の合計が合い、記録から再現できる', () => {
        let nuki = 0;
        for (let seed = 1; seed <= 6; seed++) {
            const game = make({ seed, length: seed % 2 ? 'east' : 'south' });
            let steps = 0;
            while (!game.isOver() && steps++ < 20000) {
                const seat = cpuActors(game)[0];
                expect(game.phase === 'call' ? game.h.call.options[seat].chi : []).toEqual([]);
                expect(runCpuStep(game, seat)).toBe(true);
            }
            expect(game.isOver()).toBe(true);
            expect(game.players.reduce((s, p) => s + p.score, 0) + game.round.kyotaku * 1000).toBe(105000);
            nuki += game.commands.filter(c => c.command.type === 'nuki').length;
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(Game.replay(saved.players, saved.options, saved.commands).final).toEqual(game.final);
        }
        expect(nuki).toBeGreaterThan(0);
    });

    it('おすすめの手は、どの場面でも通る', () => {
        const game = make({ seed: 9 });
        for (let steps = 0; !game.isOver() && steps < 20000; steps++) {
            const seat = game.actors()[0];
            expect(game.applyCommand(seat, suggest(game, seat)), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('4人打ちの記録とビューは今までどおり', () => {
        const game = new Game([...players(), { name: 'D', isCPU: true }], { seed: 1 });
        expect(game.options.sanma).toBeUndefined();
        expect(createGameView(game, 0).sanma).toBeUndefined();
        expect(createGameView(game, 0).players[0].nuki).toBeUndefined();
    });

    it('オンライン：部屋の人数か設定で決まり、合わなければ理由を出して始めない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あ', 'い']);
        await a.send('addCpu');
        await a.send('setSettings', { settings: { count: '4' } });
        await a.send('start');
        expect(a.last('lobby').status).toBe('lobby');
        await a.send('setSettings', { settings: { count: '3' } });
        await a.send('start');
        expect(b.last('state').view.sanma).toBe(true);
        expect(b.last('state').view.players).toHaveLength(3);
        await b.send('leave');
        expect(a.last('state').view.players[1].isCPU).toBe(true);
    });
});
