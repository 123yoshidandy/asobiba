import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import LocalGameController from '../public/js/game-controller.js';
import { createMemoryStorage } from 'test-kit/resume.js';

const create = (settings) => definition.create({
    players: [{ name: 'A' }, { name: 'B' }], settings: definition.settings.validate(settings, definition.settings.defaults()), random: () => 0.3
});

describe('オンライン対戦のゲームの定義', () => {
    it('ビューに、シードは入らない', () => {
        for (const view of [definition.view(create({}), 0), definition.spectatorView(create({}))]) {
            expect(JSON.stringify(view)).not.toContain('seed');
        }
    });

    it('知らない操作は断る', () => {
        const game = create({});
        let rejected = null;
        definition.actions.command({ game, seat: 0, message: { command: { type: 'proxy' } }, reject: (r) => { rejected = r; } });
        expect(rejected).toBeTruthy();
        expect(game.commands).toEqual([]);
    });

    it('ロビーで選んだ高さと強さが、部屋のゲームに効く', () => {
        const game = create({ height: '15', cpuLevel: 'hard' });
        expect(game.tower).toHaveLength(15);
        expect(game.options.cpuLevel).toBe('strong');
        expect(() => definition.settings.validate({ cpuLevel: 3 }, definition.settings.defaults())).toThrow();
    });

    it('タイトルで選んだ強さが、ローカル対戦に効く', () => {
        globalThis.localStorage = createMemoryStorage();
        for (const level of ['easy', 'normal', 'strong']) {
            const controller = new LocalGameController({ players: [{ name: 'A' }, { name: 'C', isCPU: true }], options: { seed: 1 }, level });
            expect(controller.level).toBe(level);
            controller.stop();
        }
    });
});
