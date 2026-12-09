import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（軍人将棋）', () => {
    it('配置のあと、相手の駒の種類は届かない。終局まで、自分の駒の種類だけが見える', async () => {
        const server = createTestServer(definition);
        const clients = await server.createRoom(['あお', 'あか']);
        const [a, b] = clients;
        await a.send('start');
        // 配置は同時に出せる
        const room = await server.store.getRoom(clients.code);
        const game = definition.restore(structuredClone(room.game));
        await a.send('command', { command: suggest(game, 0) });
        await b.send('command', { command: suggest(game, 1) });
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewA.phase).toBe('play');
        expect(viewB.you).toBe(1);
        expect(viewA.pieces.filter(p => p.seat === 1).every(p => p.type === null)).toBe(true);
        expect(viewB.pieces.filter(p => p.seat === 0).every(p => p.type === null)).toBe(true);
        expect(viewA.pieces.filter(p => p.seat === 0).every(p => p.type)).toBe(true);
        const mover = viewA.current === 0 ? viewA : viewB;
        expect(mover.moves.length).toBeGreaterThan(0);
        expect(JSON.stringify([viewA, viewB])).not.toContain('"seed"');
    });
});
