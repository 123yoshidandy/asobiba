import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { TIME_LIMITS } from '../public/js/game.js';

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

    it('時間切れのあとに届いた「次へ」は、次の回の結果を飛ばさない', async () => {
        const server = createTestServer(definition);
        const clients = await server.createRoom(['あ', 'い']);
        await clients[0].send('start');
        const send = (seat, command) => clients[seat].send('command', { command });
        const gameOf = async () => definition.restore((await server.store.getRoom(clients[0].last('joined').roomCode)).game);
        const toResult = async () => {
            let game = await gameOf();
            for (let i = 0; i < 6 && game.phase === 'play'; i++) {
                await send(game.actors()[0], { type: 'stand' });
                game = await gameOf();
            }
            expect(game.phase).toBe('result');
            return game;
        };
        const seen = (await toResult()).round;
        server.clock.now += TIME_LIMITS.result + 1; // 時間切れで、次の回が始まる
        await clients[1].send('ping');
        const round = (await toResult()).round;
        expect(round).toBe(seen + 1);
        const errors = clients[0].all('error').length;
        await send(0, { type: 'next', seen });
        let game = await gameOf();
        expect(game.players[0].ready).toBe(false);
        expect(clients[0].all('error')).toHaveLength(errors);
        // 今の回の番号なら通り、番号は記録に残らない。番号を添えない古い画面も受ける
        await send(0, { type: 'next', seen: round });
        game = await gameOf();
        expect(game.players[0].ready).toBe(true);
        expect(game.commands.at(-1).command).toEqual({ type: 'next' });
        await send(1, { type: 'next' });
        expect((await gameOf()).round).toBe(round + 1);
    });
});
