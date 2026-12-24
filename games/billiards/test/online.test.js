import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ビリヤード）', () => {
    it('ロビーで決めた設定で始まり、打った1打の軌道が、両方の席に同じ形で届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { level: 'easy' } });
        expect(b.last('lobby').settings).toEqual({ variant: 'nine', level: 'easy' });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.level).toBe('easy');
        const viewA = a.last('state').view;
        const shooter = viewA.current === 0 ? a : b;
        const other = shooter === a ? b : a;
        expect(viewA.phase).toBe('break');
        expect(viewA.placement).toBe('kitchen');
        expect(viewA.lastShot).toBe(null);
        await shooter.send('command', { command: { type: 'shoot', dx: 0, dy: -1, power: 100, spin: 0 } });
        const viewS = shooter.last('state').view;
        const viewO = other.last('state').view;
        expect(viewS.lastShot).toBeTruthy();
        expect(viewS.lastShot.tracks.length).toBeGreaterThan(0);
        // サーバーが計算した結果と軌道は、どちらの席にも同じ
        expect(viewO.lastShot).toEqual(viewS.lastShot);
        expect(viewO.balls).toEqual(viewS.balls);
        expect(viewO.shotSeq).toBe(1);
        // 軌道は、1打ぶんで、通信に載せられる大きさに収まる
        expect(JSON.stringify(viewS.lastShot).length).toBeLessThan(60000);
    });
});
