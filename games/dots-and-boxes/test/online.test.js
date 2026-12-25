import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ドット&ボックス）', () => {
    it('ロビーで決めた盤の大きさと CPU の強さで始まり、2人目は席1になる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { level: 'easy', size: 3 } });
        expect(b.last('lobby').settings).toEqual({ level: 'easy', size: 3, rule: 'standard', shape: 'square', clock: 'none' });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.level).toBe('easy');
        expect(room.game.options.size).toBe(3);
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.seat).toBe(1);
        expect(viewA.size).toBe(3);
        expect(viewA.edges).toHaveLength(24);
    });

    it('範囲外の盤の大きさは今の設定のまま', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { size: 5 } });
        await a.send('setSettings', { settings: { size: 9 } });
        expect(b.last('lobby').settings.size).toBe(5);
    });
});
