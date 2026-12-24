import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { FLEET } from '../public/js/rules.js';

const ROWS = FLEET.map((_, i) => ({ x: 0, y: i, o: 'h' }));

testOnline({ definition, suggest });

describe('オンライン対戦（海戦ゲーム）', () => {
    it('ロビーで決めた設定で始まり、人どうしは自分の艦だけが見える', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { level: 'easy', chain: true } });
        expect(b.last('lobby').settings).toEqual({ level: 'easy', chain: true, salvo: false, mobile: false });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.level).toBe('easy');
        expect(room.game.options.chain).toBe(true);
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.seat).toBe(1);
        expect(viewA.phase).toBe('place');
        expect(viewA.options).toEqual({ chain: true });
        // 両方の配置が済むまでは、どちらも相手の置いたかどうかだけが分かる
        await a.send('command', { command: { type: 'place', ships: ROWS } });
        expect(a.last('state').view.players.map(p => p.placed)).toEqual([true, false]);
        expect(JSON.stringify(b.last('state').view)).not.toMatch(/"o":"[hv]"/);
    });
});
