import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';

testOnline({ definition, suggest: (game, seat) => chooseCpuCommand(game, seat, PROFILES.normal) });

describe('オンライン対戦（八郷合戦）', () => {
    it('手の結果が両方の席に同じ盤で届き、山札とシードは送らない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('start');
        const mover = [a, b][a.last('state').view.current];
        await mover.send('command', { command: { type: 'turn', card: 0, place: [], effect: {} } });
        const views = [a, b].map(c => c.last('state').view);
        expect(views[1].board).toEqual(views[0].board);
        expect(views[0].market[0].by).not.toBeNull();
        for (const view of views) {
            expect(JSON.stringify(view)).not.toContain('seed');
            expect(JSON.stringify(view)).not.toContain('deck');
        }
    });
});
