import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（百人一首かるた）', () => {
    it('字は期限で1字ずつ出て、ビューに歌の番号は入らない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        const roomOf = async () => definition.restore(structuredClone((await server.store.getRoom(a.last('joined').roomCode)).game));
        const due = definition.deadline(await roomOf());
        server.clock.now = due;
        await a.send('ping', { clientTime: 0 });
        const view = b.last('state').view;
        expect(view.reading.shown).toBe(1);
        expect(view.reading).not.toHaveProperty('no');
        expect(JSON.stringify(view)).not.toMatch(/"seed"|"queue"/);
    });

    it('抜けた人の席は CPU になり、残った人が降りても先へ進む', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        await b.send('leave');
        await a.send('command', { command: { type: 'pass', reading: 1 } });
        expect(a.last('state').view.players[1].isCPU).toBe(true);
        expect(a.last('state').view.reading.id).toBe(2);
    });
});
