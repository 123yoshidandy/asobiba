import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest, humans: 3 });

describe('オンライン対戦（ブラックジャック）', () => {
    it('ディーラーの伏せ札・シューの並び・シードは届かない。設定はロビーで決める', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'みどり', 'きいろ']);
        await a.send('setSettings', { settings: { level: 'easy', decks: '2', rounds: '10', soft17: 'hit' } });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.options).toMatchObject({ level: 'easy', decks: 2, rounds: 10, soft17: 'hit' });
        for (const client of [a, b, c]) await client.send('command', { command: { type: 'bet', amount: 50 } });
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.rules).toMatchObject({ decks: 2, rounds: 10, soft17: 'hit' });
        const text = JSON.stringify(c.all('state').map(m => m.view));
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"shoe"');
        // 伏せ札は、開くまで、状態にも出来事にも入らない
        for (const message of c.all('state')) {
            for (const event of message.view.events) {
                if (event.state.dealer.hidden) expect(event.state.dealer.cards[1]).toBe(null);
                if (event.type === 'deal') expect(event.order.filter(o => o.to === 'dealer').at(-1).card).toBe(null);
            }
        }
    });

    it('端末から送れるのは、ベット・ヒット・スタンド・ダブル・スプリット・次へだけ（時間切れは送れない）', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        const before = (await server.store.getRoom(a.last('joined').roomCode)).version;
        await a.send('command', { command: { type: 'timeup' } });
        expect(a.last('error')).toBeTruthy();
        expect((await server.store.getRoom(a.last('joined').roomCode)).version).toBe(before);
    });
});
