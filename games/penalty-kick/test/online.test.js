import { test, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import definition from '../server/src/game-definition.js';

const suggest = (game, seat) => (game.phase === 'play' && game.picks[seat] === null
    ? { type: 'pick', zone: (game.kicks.length + seat) % 6, n: game.kicks.length }
    : null);

testOnline({ definition, suggest });

test('両方がそろうまで、相手の選んだコースは、ビューに入らない', () => {
    for (const zone of [0, 5]) {
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: definition.settings.defaults(), random: () => 0.3, firstSeat: 0 });
        definition.actions.command({ game, seat: 0, message: { command: { type: 'pick', zone, n: 0 } }, reject: () => {}, ignore: () => {} });
        for (const view of [definition.view(game, 1), definition.spectatorView(game)]) {
            expect(view.chosen).toEqual([true, false]);
            expect(view.pick).toBeNull();
            expect(view.kicks).toEqual([]);
            expect(view).not.toHaveProperty('commands');
            expect(view).not.toHaveProperty('picks');
        }
        expect(definition.view(game, 0).pick).toBe(zone);
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game))))).toEqual(game);
    }
});

test('CPU だけでも終わりまで進み、記録から作り直せる', () => {
    const players = [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];
    for (let i = 1; i <= 20; i++) {
        const game = definition.create({ players, settings: { cpuLevel: 'strong' }, random: () => i / 25, firstSeat: i % 2 });
        for (let step = 0; step < 100 && definition.cpu.needsStep(game); step++) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.restore(definition.persist(game))).toEqual(game);
    }
});
