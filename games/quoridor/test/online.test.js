import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（コリドール）', () => {
    it('ロビーで決めた CPU の強さで始まり、2人目は席1になる。手番でない席には打てる手が届かない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { level: 'easy' } });
        expect(b.last('lobby').settings).toEqual({ level: 'easy', board: 'standard', clock: 'none' });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.level).toBe('easy');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.seat).toBe(1);
        // 先手はランダム。手番の席にだけ打てる手が届く
        const [turnView, waitView] = viewB.current === 1 ? [viewB, viewA] : [viewA, viewB];
        expect(turnView.moves.length).toBeGreaterThan(0);
        expect(waitView.moves).toEqual([]);
    });
});
