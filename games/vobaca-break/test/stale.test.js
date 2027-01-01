// 遅れて届いた操作
import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

const send = (game, seat, command) => {
    let rejected = null;
    definition.actions.command({ game, seat, message: { command }, reject: (reason) => { rejected = reason; } });
    return rejected;
};

describe('遅れて届いた操作', () => {
    it('場面が進んだあとの操作は、次の場面に当てない', () => {
        const game = definition.create({ players: [{ name: 'a' }, { name: 'b' }], settings: definition.settings.defaults(), random: () => 0.4 });
        const seat = game.actors()[0];
        const command = { ...suggest(game, seat), seen: definition.view(game, seat).steps };
        expect(command.seen).toBe(0);
        expect(send(game, seat, command)).toBeNull();
        const next = game.actors()[0];
        expect(send(game, next, { ...suggest(game, next), seen: 0 })).toBe('場面が先に進みました');
        expect(send(game, next, suggest(game, next))).toBeNull(); // 印のない古い画面
        expect(game.commands.some(entry => 'seen' in entry.command)).toBe(false);
    });
});
