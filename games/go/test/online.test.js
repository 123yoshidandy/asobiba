import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';

// 手は定義の CPU に選ばせる（suggest は打つ段階だけで、死に石を決める段階では null を返すため）
testOnline({ definition });

describe('オンライン対戦（囲碁）', () => {
    it('席0が黒で先に打ち、席1には白の番を待つビューが届く', async () => {
        const server = createTestServer(definition, { random: () => 0 });   // ホストが黒
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('start');
        expect(a.last('state').view.myTurn).toBe(true);
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.myTurn).toBe(false);
        expect(view.toPlay).toBe(1); // 1 が黒
    });

    it('先手の引き直しで席1が先手になると、席1が黒になる（ビューの番号は色の順）', async () => {
        const server = createTestServer(definition, { random: () => 0.9 });
        const [a, b] = await server.createRoom(['ホスト', 'ゲスト']);
        await a.send('start');
        const view = b.last('state').view;
        expect([view.you, view.current, view.toPlay, view.myTurn]).toEqual([0, 0, 1, true]);
        expect(view.players.map(p => p.name)).toEqual(['ゲスト', 'ホスト']);
        await b.send('command', { command: { type: 'resign' } });
        expect(a.last('state').view.winner).toBe(1);   // 白（ホスト）の勝ち
    });

    it('置き碁は firstSeat に関係なく席0が黒', () => {
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], options: { size: 9, handicap: 2 }, firstSeat: 1, now: 0 });
        expect(game.options.blackSeat).toBeUndefined();
        expect(game.current).toBe(1);
    });

    it('ロビーで決めた盤の大きさで始まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('setSettings', { settings: { size: '13' } });
        expect(b.last('lobby').settings).toEqual({ size: '13', variant: 'normal', clock: 'none', level: 'normal' });
        await a.send('start');
        expect(b.last('state').view.size).toBe(13);
    });
});
