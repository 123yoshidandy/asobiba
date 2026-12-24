import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { suggest } from '../public/js/cpu-player.js';
import { snapshot } from './helpers.js';

const create = (settings = definition.settings.defaults()) => definition.create({
    players: [{ name: 'A' }, { name: 'B', isCPU: true }], settings, random: createRandom(5)
});

describe('オンライン対戦のゲームの定義', () => {
    it('設定の既定と検証', () => {
        const defaults = definition.settings.defaults();
        expect(defaults).toEqual({ rounds: '3', level: 'normal' });
        expect(definition.settings.validate({ level: 'hard', extra: 1 }, defaults)).toEqual({ rounds: '3', level: 'strong' });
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
