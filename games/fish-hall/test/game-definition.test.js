import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';

const create = () => definition.create({
    players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], settings: definition.settings.defaults(), random: () => 0.3
});

describe('オンライン対戦のゲームの定義', () => {
    it('ビューに、シードや山札は入らない。観戦者には手札もない', () => {
        for (const view of [definition.view(create(), 0), definition.spectatorView(create())]) {
            const text = JSON.stringify(view);
            expect(text).not.toContain('seed');
            expect(view.deck).toBeUndefined();
        }
        expect(definition.spectatorView(create()).hand).toEqual([]);
    });

    it('知らない操作は断る', () => {
        const game = create();
        let rejected = null;
        definition.actions.command({ game, seat: game.actors()[0], message: { command: { type: 'proxy' } }, reject: (r) => { rejected = r; } });
        expect(rejected).toBeTruthy();
        expect(game.commands).toEqual([]);
    });

    it('設定の強さを読み替える', () => {
        expect(definition.settings.validate({ cpuLevel: 'hard' }, definition.settings.defaults()).cpuLevel).toBe('strong');
        expect(() => definition.settings.validate({ cpuLevel: 3 }, definition.settings.defaults())).toThrow();
    });
});
