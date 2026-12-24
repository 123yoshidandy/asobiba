import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';

describe('オンライン対戦のゲームの定義', () => {
    const create = () => definition.create({
        players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], settings: definition.settings.defaults(), random: () => 0.3, now: 1000
    });

    it('ビューに、シードや山の中身は入らない。相手の伏せた数も入らない', () => {
        const game = create();
        const view = definition.view(game, 0);
        expect(JSON.stringify(view)).not.toContain('seed');
        expect(view.deck).toBeUndefined();
        expect(view.players[1].row.every(t => t.id === null)).toBe(true);
        expect(definition.spectatorView(game).players.flatMap(p => p.row).every(t => t.id === null)).toBe(true);
    });

    it('時間切れは、番の人の代わりに進める。端末からの申告は断る', () => {
        const game = create();
        const seat = game.turn;
        let rejected = null;
        definition.actions.command({ game, seat, message: { command: { type: 'timeout', seats: [seat] } }, reject: (r) => { rejected = r; }, now: () => 5000 });
        expect(rejected).toBeTruthy();
        definition.onDeadline({ game, now: () => 60000, ignore: () => { throw new Error('ignored'); } });
        expect(game.commands.at(-1).command.type).toBe('timeout');
        expect(game.turn).not.toBe(seat);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(definition.restore(saved).drawn).toBe(game.drawn);
    });

    it('設定の強さを読み替える', () => {
        expect(definition.settings.validate({ cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ cpuLevel: 'strong' });
        expect(() => definition.settings.validate({ cpuLevel: 3 }, definition.settings.defaults())).toThrow();
    });
});
