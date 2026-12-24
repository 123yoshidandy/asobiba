import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { geometry, winAt, createState, step, legalCommands } from '../public/js/rules.js';
import { chooseCommand } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

const geo = geometry(5);
const at = (q, r) => geo.coords.findIndex(c => c[0] === q && c[1] === r);
const board = (coords) => {
    const cells = new Array(geo.count).fill(0);
    coords.forEach(([q, r]) => { cells[at(q, r)] = 1; });
    return cells;
};
const RING = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

describe('勝ちの形', () => {
    it('盤のマス数と、角と辺', () => {
        expect(geo.count).toBe(61);
        expect(geometry(6).count).toBe(91);
        expect(geo.corner.filter(Boolean)).toHaveLength(6);
        expect(geo.edge.filter(Boolean)).toHaveLength(18);
    });

    it('輪：中が空きでも、自分の石でもよい', () => {
        const cells = board(RING);
        expect(winAt(5, cells, at(1, 0)).reason).toBe('ring');
        cells[at(0, 0)] = 1;
        expect(winAt(5, cells, at(0, 0)).reason).toBe('ring');
    });

    it('三角に固まった石は輪ではない', () => {
        expect(winAt(5, board([[0, 0], [1, 0], [1, -1]]), at(0, 0))).toBeNull();
    });

    it('橋と三又', () => {
        const bridge = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map(q => [q, 0]);
        expect(winAt(5, board(bridge), at(0, 0)).reason).toBe('bridge');
        const fork = [[0, 0], [1, 0], [2, 0], [3, 0], [4, -1], [4, -2], [0, -1], [0, -2], [0, -3], [1, -4], [-1, 1], [-2, 2], [-3, 3], [-3, 4]];
        expect(winAt(5, board(fork), at(0, 0))?.reason).toBeDefined();
    });
});

describe('交換の決まり', () => {
    const players = [{ name: 'a' }, { name: 'b' }];

    it('2手目だけ交換でき、黒の持ち主が入れ替わる', () => {
        const game = new Game(players, { swap: 'on' });
        expect(game.applyCommand(0, { type: 'place', at: 0 })).toBe(true);
        expect(game.applyCommand(1, { type: 'swap' })).toBe(true);
        expect(game.firstSeat).toBe(1);
        expect(game.current).toBe(0);
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false);
        const again = Game.replay(game.players, game.options, game.commands);
        expect(createGameView(again, 0)).toEqual(createGameView(game, 0));
    });

    it('なしの盤では交換できない', () => {
        const state = step(createState('5', 'off'), { type: 'place', at: 0 });
        expect(legalCommands(state).some(c => c.type === 'swap')).toBe(false);
    });
});

describe('記録からの再現', () => {
    it('ふつうどうしの対局が最後まで進み、記録から同じ局面になる', () => {
        const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { board: '6' });
        for (let i = 0; i < 100 && !game.isOver(); i++) game.applyCommand(game.current, chooseCommand(game.state, 'normal', i + 1));
        expect(game.isOver()).toBe(true);
        expect(Game.replay(game.players, game.options, game.commands).state).toEqual(game.state);
    });
});
