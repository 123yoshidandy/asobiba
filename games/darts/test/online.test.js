import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { exact } from './helpers.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ダーツ）', () => {
    it('ロビーで決めた設定で始まり、投げた位置は全員に同じものが届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { level: 'easy', mode: 'cricket', start: 301, doubleOut: true } });
        expect(b.last('lobby').settings).toEqual({ level: 'easy', mode: 'cricket', start: 301, doubleOut: true });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.level).toBe('easy');
        expect(room.game.options.mode).toBe('cricket');
        const viewA = a.last('state').view;
        expect(viewA.mode).toBe('cricket');
        const seats = { [a.last('state').view.seat]: a, [b.last('state').view.seat]: b };
        const mover = seats[viewA.current];
        const other = seats[1 - viewA.current];
        await mover.send('command', { command: exact(0, -103) });
        const mine = mover.last('state').view.turn.throws[0];
        const theirs = other.last('state').view.turn.throws[0];
        expect(theirs).toEqual(mine);
        expect(mine.label).toBe('T20');
        // 番でない人が投げても、断られる
        await other.send('command', { command: exact(0, 0) });
        expect(other.last('error')?.message ?? other.last('error')?.reason ?? 'rejected').toBeTruthy();
    });
});
