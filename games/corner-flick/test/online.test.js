import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';

testOnline({ definition, suggest: (game, seat) => chooseCpuCommand(game, seat, PROFILES.easy) });

describe('オンライン対戦（四隅はじき）', () => {
    it('打った結果が両方の席と観戦に同じ盤で届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('start');
        const watcher = server.connect();
        await watcher.send('join', { roomCode: a.last('joined').roomCode, name: 'みる', spectate: true });
        const thrower = [a, b][a.last('state').view.current];
        await thrower.send('command', { command: { type: 'flick', pos: 0, aim: 0, power: 0.6 } });
        const views = [a, b, watcher].map(c => c.last('state').view);
        expect(views[1].coins).toEqual(views[0].coins);
        expect(views[2].coins).toEqual(views[0].coins);
    });
});
