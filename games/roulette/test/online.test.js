import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest, humans: 3 });

describe('オンライン対戦（ルーレット）', () => {
    it('玉の目はサーバーが決める。ベットは全員が同時にして、全員が賭け終えるまで、ほかの席の賭けは届かない。シードは届かない', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'みどり', 'きいろ']);
        await a.send('setSettings', { settings: { level: 'easy', rounds: '10' } });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.options).toMatchObject({ level: 'easy', rounds: 10, mode: 'versus' });
        await a.send('command', { command: { type: 'bet', bets: [{ key: 'n:7', amount: 50 }] } });
        const mid = c.last('state').view;
        expect(mid.you).toBe(2);
        expect(mid.players[0].betPlaced).toBe(true);
        expect(mid.players[0].bets).toEqual([]);      // 玉が回るまで、中身は見えない
        expect(mid.rules).toMatchObject({ rounds: 10, mode: 'versus' });
        await b.send('command', { command: { type: 'bet', bets: [] } });
        await c.send('command', { command: { type: 'bet', bets: [{ key: 'red', amount: 100 }] } });
        const view = c.last('state').view;
        expect(view.phase).toBe('result');
        expect(view.players[0].bets).toEqual([expect.objectContaining({ key: 'n:7', amount: 50 })]);
        expect(view.history).toHaveLength(1);
        const text = JSON.stringify(c.all('state').map(m => m.view));
        expect(text).not.toContain('seed');
    });

    it('端末から送れるのは、ベットと次へだけ（時間切れは送れない。やめるは遊び放題だけ）', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        const before = (await server.store.getRoom(a.last('joined').roomCode)).version;
        await a.send('command', { command: { type: 'timeup' } });
        expect(a.last('error')).toBeTruthy();
        await a.send('command', { command: { type: 'quit' } });
        expect((await server.store.getRoom(a.last('joined').roomCode)).version).toBe(before);
    });
});
