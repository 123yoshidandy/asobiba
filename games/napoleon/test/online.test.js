import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ナポレオン）', () => {
    it('自分の手札だけが届き、ほかの人の手札は届かない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('start');
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.players.length).toBe(5);
        expect(view.hand.length).toBe(10);
        expect(view.kitty).toEqual([]);
        expect(JSON.stringify(view)).not.toContain('"hands"');
    });

    it('部屋の設定で選んだルールとラウンドの数で始まる', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('setSettings', { settings: { rounds: '1', jokerKiller: 'on', firstTrick: 'on' } });
        await a.send('start');
        const view = a.last('state').view;
        expect(view.rounds).toBe(1);
        expect(view.rules).toEqual({ jokerKiller: true, same2: false, firstTrick: true });
    });
});
