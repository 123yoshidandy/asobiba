import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest, humans: 3 });

describe('オンライン対戦（スリーカードポーカー）', () => {
    it('ディーラーの札・ほかの席の札・山札・シードは届かない。設定はロビーで決める', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'みどり', 'きいろ']);
        await a.send('setSettings', { settings: { level: 'easy', rounds: '10' } });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.options).toMatchObject({ level: 'easy', rounds: 10 });
        for (const client of [a, b, c]) await client.send('command', { command: { type: 'bet', ante: 50, pairPlus: 10 } });
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.rules).toMatchObject({ rounds: 10 });
        expect(view.phase).toBe('decide');
        const text = JSON.stringify(c.all('state').map(m => m.view));
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"deck"');
        // 自分以外の札と、ディーラーの札は、勝負まで、状態にも出来事にも入らない
        for (const [client, seat] of [[a, 0], [b, 1], [c, 2]]) {
            for (const message of client.all('state')) {
                for (const state of [message.view, ...message.view.events.map(e => e.state)]) {
                    if (state.showdown) continue;
                    expect(state.dealer.cards.every(card => card === null)).toBe(true);
                    state.players.forEach(p => { if (p.id !== seat && p.hand) expect(p.hand.cards.every(card => card === null)).toBe(true); });
                }
                for (const event of message.view.events) {
                    if (event.type === 'deal') event.order.forEach(o => expect(o.card === null).toBe(o.to !== seat));
                }
            }
        }
        expect(b.last('state').view.players[1].hand.cards.every(Boolean)).toBe(true);
    });

    it('端末から送れるのは、ベット・プレイ・フォールド・次へだけ（時間切れは送れない）', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        const before = (await server.store.getRoom(a.last('joined').roomCode)).version;
        await a.send('command', { command: { type: 'timeup' } });
        expect(a.last('error')).toBeTruthy();
        expect((await server.store.getRoom(a.last('joined').roomCode)).version).toBe(before);
    });
});
