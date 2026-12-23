import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（将棋）', () => {
    it('先手と後手に、それぞれの席のビューで同じ盤面が届く', async () => {
        const server = createTestServer(definition, { random: () => 0 });   // ホストが先手
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        const va = a.last('state').view;
        const vb = b.last('state').view;
        expect(va.you).toBe(0);
        expect(vb.you).toBe(1);
        expect(vb.board).toEqual(va.board);
    });

    it('先手の引き直しで席1が先手になると、席1が ▲ になる（ビューの番号は先手後手の順）', async () => {
        const server = createTestServer(definition, { random: () => 0.9 });
        const [a, b] = await server.createRoom(['ホスト', 'ゲスト']);
        await a.send('start');
        const view = b.last('state').view;
        expect([view.you, view.current, view.myTurn]).toEqual([0, 0, true]);
        expect(view.players.map(p => p.name)).toEqual(['ゲスト', 'ホスト']);
        await b.send('command', { command: { type: 'resign' } });
        expect(a.last('state').view.winner).toBe(1);   // 後手（ホスト）の勝ち
    });

    it('記録の senteSeat は保存から戻り、駒落ちでは使わない', () => {
        const players = [{ name: 'A' }, { name: 'B' }];
        const game = definition.create({ players, settings: {}, firstSeat: 1, now: 0 });
        expect(game.options).toEqual({ senteSeat: 1 });
        expect(definition.restore(definition.persist(game)).current).toBe(1);
        const handicap = definition.create({ players, settings: { handicap: 'lance', giver: 'host' }, firstSeat: 1, now: 0 });
        expect(handicap.options).toEqual({ handicap: 'lance', upper: 0 });
        expect(handicap.current).toBe(0);
    });
});
