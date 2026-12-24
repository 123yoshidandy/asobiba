import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';

describe('オンライン対戦のゲームの定義', () => {
    const create = () => definition.create({
        players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], settings: definition.settings.defaults(), random: () => 0.3, now: 1000
    });

    it('ビューに、シードや乱数は入らない', () => {
        const text = JSON.stringify(definition.view(create(), 0));
        expect(text).not.toContain('seed');
        expect(text).not.toContain('random');
    });

    it('時間切れは、番の人の1手を代わりに進める。端末からの申告は断る', () => {
        const game = create();
        const seat = game.turn;
        let rejected = null;
        definition.actions.command({ game, seat, message: { command: { type: 'timeout', seats: [seat] } }, reject: (r) => { rejected = r; }, now: () => 5000 });
        expect(rejected).toBeTruthy();
        definition.onDeadline({ game, now: () => 40000, ignore: () => { throw new Error('ignored'); } });
        expect(game.commands.at(-1).command.type).toBe('timeout');
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(definition.restore(saved).rolled).toEqual(game.rolled);
    });

    it('設定の強さを読み替える', () => {
        expect(definition.settings.validate({ cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ cpuLevel: 'strong' });
        expect(() => definition.settings.validate({ cpuLevel: 3 }, definition.settings.defaults())).toThrow();
    });
});
