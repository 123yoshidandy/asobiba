import { describe, it, expect } from 'vitest';
import Game, { SEA_WIN_POINTS, SEA_SHORT_WIN_POINTS, SHIP_PIECES } from '../public/js/game.js';
import { GEOMETRY, SEA_GEOMETRY, islandOfVertex, shipEdge, roadEdge } from '../public/js/board.js';
import { createGameView, pointBreakdown } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const cpus = (n) => Array.from({ length: n }, (_, i) => ({ name: `c${i}`, isCPU: true }));
const newGame = (options = {}, n = 2) => new Game(cpus(n), { seed: 7, map: 'islands', ...options });

function finishSetup(game) {
    while (game.phase === 'setup') {
        const seat = game.actors()[0];
        runCpuStep(game, seat);
    }
}

describe('航海', () => {
    it('大きな島19枚と小さな島3つの盤になり、番号は基本の形と重なる', () => {
        const game = newGame();
        const land = game.board.hexes.filter(h => h.terrain !== 'sea');
        expect(game.board.hexes).toHaveLength(SEA_GEOMETRY.hexes.length);
        expect(land.filter(h => h.island === 0)).toHaveLength(19);
        expect(new Set(land.map(h => h.island))).toEqual(new Set([0, 1, 2, 3]));
        expect(game.board.harbors).toHaveLength(9);
        GEOMETRY.vertices.forEach((v, i) => expect(SEA_GEOMETRY.vertices[i]).toMatchObject({ x: v.x, y: v.y }));
        expect(game.winPoints).toBe(SEA_WIN_POINTS);
        expect(newGame({ short: true }).winPoints).toBe(SEA_SHORT_WIN_POINTS);
        expect(game.players[0].pieces.ship).toBe(SHIP_PIECES);
    });

    it('基本の盤には船がなく、ビューにも入らない', () => {
        const game = new Game(cpus(2), { seed: 7 });
        expect(game.players[0].pieces.ship).toBeUndefined();
        expect(createGameView(game, 0)).not.toHaveProperty('ships');
        expect(createGameView(game, 0).options).not.toHaveProperty('shipSpots');
    });

    it('最初の開拓地は大きな島だけ。道と船は自分の建物のある角でだけつながる', () => {
        const game = newGame();
        const seat = game.currentPlayerIndex;
        game.settlementSpots(seat).forEach(v => expect(islandOfVertex(game.board, v)).toBe(0));
        finishSetup(game);
        game.players.forEach(p => {
            game.roadSpots(p.id).forEach(e => expect(roadEdge(game.board, e)).toBe(true));
            game.shipSpots(p.id).forEach(e => expect(shipEdge(game.board, e)).toBe(true));
        });
        const view = createGameView(game, null);
        expect(view.ships).toHaveLength(SEA_GEOMETRY.edges.length);
        view.players.forEach(p => expect(p.hand).toBeNull());
    });

    it('小さな島に建物があると、島ごとに2点', () => {
        const game = newGame();
        finishSetup(game);
        const before = game.points(0);
        const vertex = SEA_GEOMETRY.vertices.find(v => islandOfVertex(game.board, v.id) > 0).id;
        game.buildings[vertex] = { owner: 0, type: 'settlement' };
        expect(game.points(0)).toBe(before + 3);
        expect(pointBreakdown(createGameView(game, 0), 0).island).toBe(2);
    });

    it.each(['classic', 'realtime'])('CPU 同士で終局し、記録から同じ対局になる（%s）', (mode) => {
        for (const level of ['easy', 'normal', 'strong']) {
            const players = cpus(3);
            const game = new Game(players, { seed: 2, mode, map: 'islands' });
            for (let i = 0; i < 6000 && game.phase !== 'end'; i++) {
                if (game.isRealtimeSetup()) runCpuStep(game, game.actors()[0], level);
                else runCpuStep(game, undefined, level);
            }
            expect(game.phase).toBe('end');
            const copy = Game.replay(players, { seed: 2, mode, map: 'islands', rules: game.rules }, game.commands);
            expect(createGameView(copy, null)).toEqual(createGameView(game, null));
        }
    });
});
