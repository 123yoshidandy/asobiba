import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { runCpuStep, cpuActors } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { suggest } from '../public/js/cpu-player.js';
import { snapshot } from './helpers.js';

const create = (settings = definition.settings.defaults()) => definition.create({
    players: [{ name: 'A' }, { name: 'B', isCPU: true }], settings, random: createRandom(5)
});

describe('オンライン対戦のゲームの定義', () => {
    it('設定の既定と検証', () => {
        const defaults = definition.settings.defaults();
        expect(defaults).toEqual({ rounds: '3', level: 'normal', rule: 'bigtwo' });
        expect(definition.settings.validate({ level: 'hard', extra: 1 }, defaults)).toEqual({ rounds: '3', level: 'strong', rule: 'bigtwo' });
        expect(() => definition.settings.validate({ rounds: '9' }, defaults)).toThrow();
    });

    it('操作の記録から同じ状態に戻し、通らない操作は断る', () => {
        const game = create();
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        const seat = game.actors()[0];
        const command = suggest(game, seat);
        definition.actions.command({ game, seat, message: { command: { ...command, extra: 1 } }, reject: (m) => { throw new Error(m); } });
        expect(game.commands.at(-1).command).toEqual(command);
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(snapshot(restored)).toBe(snapshot(game));
        let rejected = null;
        const before = snapshot(game);
        definition.actions.command({ game, seat: 0, message: { command: { type: 'nope' } }, reject: (m) => { rejected = m; } });
        expect(rejected).toBeTypeOf('string');
        expect(snapshot(game)).toBe(before);
    });
});

describe('送る出来事', () => {
    it('since がないときは全部、対戦の途中は新しい16件だけを送る', () => {
        const players = Array.from({ length: 4 }, (_, i) => ({ name: `p${i}`, isCPU: true }));
        const game = definition.create({ players, settings: definition.settings.defaults(), random: () => 0.3, now: 0 });
        for (let i = 0; i < 200 && game.events.length < 30 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0]);
        const all = definition.view(game, 0, { since: null }).events;
        expect(all.length).toBeGreaterThanOrEqual(30);
        expect(definition.view(game, 0, { since: game.logTotal }).events).toEqual(all.slice(-16));
        expect(definition.spectatorView(game, { since: game.logTotal }).events).toHaveLength(16);
    });
});
