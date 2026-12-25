import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';

testOnline({ definition, suggest: (game, seat) => chooseCpuCommand(game, seat, PROFILES.normal) });

describe('オンライン対戦（丘ごえ砲台）', () => {
    it('撃った結果が両方の席と観戦に同じ地形で届き、シードは送らない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('start');
        const watcher = server.connect();
        await watcher.send('join', { roomCode: a.last('joined').roomCode, name: 'みる', spectate: true });
        const shooter = [a, b][a.last('state').view.current];
        await shooter.send('command', { command: { type: 'fire', angle: 60, power: 60, weapon: 'normal' } });
        const views = [a, b, watcher].map(c => c.last('state').view);
        expect(views[1].heights).toEqual(views[0].heights);
        expect(views[2].heights).toEqual(views[0].heights);
        for (const view of views) expect(JSON.stringify(view)).not.toContain('seed');
    });
});
