import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（カーリング）', () => {
    it('ロビーで決めた設定で始まり、投げた結果が両方の席に同じ石で届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { level: 'easy' } });
        expect(b.last('lobby').settings).toEqual({ level: 'easy', mode: 'standard' });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.level).toBe('easy');
        const viewA = a.last('state').view;
        const first = viewA.first;
        const thrower = [a, b][first];
        await thrower.send('command', { command: { type: 'throw', aim: 0, power: 0.52, curl: 'in', sweeps: [] } });
        const after = [a.last('state').view, b.last('state').view];
        expect(after[0].stones).toEqual(after[1].stones);
        expect(after[0].stones.length).toBe(1);
        // 端末は、出来事の「投げる前の石・投げ方」から同じ軌道をなぞり、最後はサーバーの石に合わせる
        const event = after[0].events.find(e => e.type === 'throw');
        expect(event.after).toEqual(after[0].stones);
        expect(event.shot.sweeps).toEqual([]);
        // 投げ終えた席が続けて投げるのは断られ、相手の番になっている
        const errors = thrower.all('error').length;
        await thrower.send('command', { command: { type: 'throw', aim: 0, power: 0.52, curl: 'in', sweeps: [] } });
        expect(thrower.all('error').length).toBe(errors + 1);
        expect(a.last('state').view.current).toBe(1 - first);
    });
});
