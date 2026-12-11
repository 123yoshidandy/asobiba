import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest, humans: 3 });

describe('オンライン対戦（おいちょかぶ）', () => {
    it('ほかの席の札・山札の並び・シードは届かない。設定はロビーで決める', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'みどり', 'きいろ']);
        await a.send('setSettings', { settings: { level: 'easy', rounds: '5' } });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.options).toMatchObject({ level: 'easy', rounds: 5 });
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.rules).toEqual({ rounds: 5 });
        const text = JSON.stringify(c.all('state').map(m => m.view));
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"deck"');
        // 自分の札だけが見える。状態にも出来事にも、ほかの席の札は入らない（勝負で開くまで）
        for (const message of c.all('state')) {
            for (const event of [...message.view.events]) {
                if (!event.state.revealed) {
                    event.state.players.filter(p => p.id !== 2).forEach(p => expect(p.cards.every(card => card === null)).toBe(true));
                }
                if (event.type === 'deal') expect(event.order.filter(o => o.card).every(o => o.to === 2)).toBe(true);
            }
        }
    });

    it('端末から送れるのは、ヒット・スタンド・次へだけ（時間切れは送れない）', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        const before = (await server.store.getRoom(a.last('joined').roomCode)).version;
        await a.send('command', { command: { type: 'timeup' } });
        expect(a.last('error')).toBeTruthy();
        expect((await server.store.getRoom(a.last('joined').roomCode)).version).toBe(before);
    });
});
