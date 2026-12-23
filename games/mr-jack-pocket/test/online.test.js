import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';

testOnline({ definition });

describe('オンライン対戦（ミスター・ジャック・ポケット）', () => {
    it('刑事側のビューには、ジャックの正体とジャック側のアリバイカードが入らない', async () => {
        const server = createTestServer(definition, { random: () => 0 });   // ホストがジャック
        const [a, b] = await server.createRoom(['ジャック', '刑事']);
        await a.send('start');
        const jackView = a.last('state').view;
        const detectiveView = b.last('state').view;
        expect(jackView.you).toBe(0);
        expect(jackView.jack).toBeTruthy();
        expect(detectiveView.you).toBe(1);
        expect(detectiveView.jack).toBeNull();
        expect(detectiveView.jackCards).toBeNull();
    });

    it('くじで席1がジャックになると、正体は席1にだけ届く（ビューの番号は役の順）', async () => {
        const server = createTestServer(definition, { random: () => 0.9 });
        const [a, b] = await server.createRoom(['ホスト', 'ゲスト']);
        await a.send('start');
        const hostView = a.last('state').view;
        const guestView = b.last('state').view;
        expect([hostView.you, guestView.you]).toEqual([1, 0]);
        expect(guestView.players.map(p => p.name)).toEqual(['ゲスト', 'ホスト']);
        expect(guestView.jack).toBeTruthy();
        expect(hostView.jack).toBeNull();
        expect(hostView.jackCards).toBeNull();
        // ラウンド1は刑事側（ホスト）から
        expect(hostView.answering).toEqual([hostView.you]);
    });
});
