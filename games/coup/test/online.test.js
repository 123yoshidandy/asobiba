import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（クー）', () => {
    it('前の宣言への返事が遅れて届いたら、次の宣言には当てずに断る。場面の番号のない返事は今までどおり', async () => {
        const server = createTestServer(definition);
        const clients = await server.createRoom(['あか', 'あお', 'みどり']);
        await clients[0].send('start');
        const game = async () => definition.restore((await server.store.getRoom(clients.code)).game);
        const first = (await game()).current;
        const [a, b] = [(first + 1) % 3, (first + 2) % 3];
        await clients[first].send('command', { command: { type: 'action', action: 'tax' } });
        await clients[a].send('command', { command: { type: 'allow', seen: '1:challengeAction' } });
        await clients[b].send('command', { command: { type: 'allow' } });
        await clients[a].send('command', { command: { type: 'action', action: 'tax' } });
        await clients[b].send('command', { command: { type: 'challenge', seen: '1:challengeAction' } });
        expect(clients[b].last('error').message).toBe('宣言が先に進みました');
        expect((await game()).commands).toHaveLength(4);
        await clients[b].send('command', { command: { type: 'allow', seen: '2:challengeAction' } });
        expect((await game()).commands).toHaveLength(5);
    });

    it('ほかの席の伏せ札と山札の並びはビューに入らず、枚数だけが入る', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.players[1].hand).toHaveLength(2);
        expect(view.players[0].hand).toBeNull();
        expect(view.players[0].cardCount).toBe(2);
        expect(view.deckCount).toBeGreaterThan(0);
        expect(JSON.stringify(view)).not.toContain('"deck":');
    });
});
