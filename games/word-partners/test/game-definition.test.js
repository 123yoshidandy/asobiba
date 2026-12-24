import { test, expect } from 'vitest';
import definition from '../server/src/game-definition.js';

const create = () => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: definition.settings.defaults(), random: () => 0.3 });

test('ビューに、シードも相手の色も入らない', () => {
    const game = create();
    for (const view of [definition.view(game, 0), definition.view(game, 1), definition.spectatorView(game)]) {
        expect(JSON.stringify(view)).not.toContain('seed');
        expect(view.keys).toBeNull();
    }
    expect(definition.spectatorView(game).key).toBeNull();
});

test('知らない操作は断る。設定は決めた値だけ', () => {
    const game = create();
    let rejected = null;
    definition.actions.command({ game, seat: 0, message: { command: { type: 'proxy' } }, reject: (r) => { rejected = r; } });
    expect(rejected).toBeTruthy();
    expect(game.commands).toEqual([]);
    expect(definition.settings.validate({ tokens: '99' }, definition.settings.defaults()).tokens).toBe('13');
});
