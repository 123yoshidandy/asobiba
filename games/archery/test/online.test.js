import { test, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import definition from '../server/src/game-definition.js';
import { CENTER, TOTAL } from '../public/js/game.js';
import { turnOf } from '../public/js/versus.js';

const suggest = (game, seat) => (turnOf(game) === seat
    ? { type: 'shoot', x: CENTER.x, y: CENTER.y - 30, t: 40 + seat * 7, n: game.arrows.length }
    : null);

testOnline({ definition, suggest });

const create = (names, seed, extra = {}) => definition.create({
    players: names.map(name => ({ name, ...extra })), settings: definition.settings.defaults(), random: () => seed, firstSeat: 0
});

test('同じ回の風は全員に同じで、射る順は回ごとにずれる', () => {
    const game = create(['A', 'B', 'C'], 0.4, { isCPU: true });
    for (let i = 0; i < 6; i++) definition.cpu.step(game);
    expect(game.arrows.map(a => a.seat)).toEqual([0, 1, 2, 1, 2, 0]);
    expect(game.arrows[1].wind).toEqual(game.arrows[0].wind);
    expect(game.arrows[2].wind).toEqual(game.arrows[0].wind);
});

test('CPU だけでも終わりまで進み、記録から作り直せる。ビューにシードはない', () => {
    for (let i = 1; i <= 20; i++) {
        const game = create(['A', 'B', 'C', 'D'], i / 25, { isCPU: true });
        for (let step = 0; step < 100 && definition.cpu.needsStep(game); step++) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(game.round).toBeGreaterThanOrEqual(TOTAL - 1);
        expect(game.winners.length).toBeGreaterThan(0);
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game))))).toEqual(game);
        expect(JSON.stringify(definition.spectatorView(game))).not.toContain('seed');
    }
});
