import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, winRisk } from '../public/js/cpu-player.js';
import { isClear, kindOf } from '../public/js/tiles.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isCPU: true }));
const make = (options = {}, n = 4) => new Game(players(n), { seed: 11, length: 'east', clear: true, ...options });
const step = (game) => runCpuStep(game, cpuActors(game)[0]);

describe('透ける牌', () => {
    it('ほかの人の手と山は、透ける牌だけがビューに入る', () => {
        const game = make();
        const view = createGameView(game, 0);
        for (const p of view.players.slice(1)) {
            expect(p.hand).toBeNull();
            expect(p.clearHand.every(isClear)).toBe(true);
            expect(p.clearHand.length).toBe(game.h.hands[p.id].filter(isClear).length);
        }
        expect(view.clearWall.length).toBe(game.h.wall.length);
        expect(view.clearWall.every(id => id === null || isClear(id))).toBe(true);
        expect(view.clearWall[0]).toBe(isClear(game.h.wall.at(-1)) ? game.h.wall.at(-1) : null);
        expect(createGameView(game, null).players.every(p => p.hand === null && p.clearHand)).toBe(true);
    });

    it('透けない牌だけを入れ替えても、ビューは変わらない', () => {
        const game = make();
        for (let i = 0; i < 20 && game.phase !== 'result'; i++) step(game);
        const before = JSON.stringify(createGameView(game, 0));
        const spots = [game.h.hands[1], game.h.hands[2], game.h.hands[3], game.h.wall]
            .flatMap(list => list.map((id, i) => ({ list, i, id })).filter(s => !isClear(s.id)));
        const ids = spots.map(s => s.id);
        ids.push(ids.shift());
        spots.forEach((s, n) => { s.list[s.i] = ids[n]; });
        expect(new Set(ids.map(kindOf)).size).toBeGreaterThan(1);
        expect(JSON.stringify(createGameView(game, 0))).toBe(before);
    });

    it('指定がなければ、ほかの人の手も山も出さない', () => {
        const view = createGameView(new Game(players(4), { seed: 11 }), 0);
        expect(view.clear).toBeUndefined();
        expect(view.clearWall).toBeUndefined();
        expect(view.players[1].clearHand).toBeUndefined();
    });

    it('手がすべて見える相手の待ちは、当たると分かる', () => {
        const game = make();
        const view = createGameView(game, 0);
        const p = view.players[1];
        // 123m 456m 789m 123p と、5s の単騎
        p.clearHand = [0, 4, 8, 12, 17, 20, 24, 28, 32, 36, 40, 44, 89];
        p.handCount = 13;
        p.discards = [];
        view.players[2].clearHand = undefined;
        view.players[3].clearHand = undefined;
        expect(winRisk(view)[kindOf(89)]).toBe(1);
    });

    it('4人打ちと3人打ちの対局が最後まで進み、記録から再現できる', () => {
        for (const sanma of [false, true]) {
            const game = make({ sanma }, sanma ? 3 : 4);
            let steps = 0;
            while (!game.isOver() && steps++ < 6000) expect(step(game)).toBe(true);
            expect(game.isOver()).toBe(true);
            const data = game.persist();
            expect(Game.replay(data.players, data.options, data.commands).final).toEqual(game.final);
        }
    }, 60000);
});
