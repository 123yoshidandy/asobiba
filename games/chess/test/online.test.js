import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { decide } from '../public/js/cpu-player.js';

// 終局まで打つので、その席のビューを作り、浅く読む CPU（やさしい）で手を選ぶ（ヒントのふつうで読むと 10 秒かかる）
testOnline({ definition, pick: (game, seat) => (game.isOver() ? null : decide(createGameView(game, seat), 'easy')) });

describe('オンライン対戦（チェス）', () => {
    it('席0が白・席1が黒で、各席のビューの you はその席になり、待ったはできない', async () => {
        const server = createTestServer(definition, { random: () => 0 });   // ホストが先手
        const [a, b] = await server.createRoom(['しろ', 'くろ']);
        await a.send('start');
        expect(a.last('state').view.you).toBe(0);
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.canUndo).toBeFalsy();
    });

    it('先手の引き直しで席1が先手になると、席1が白になる（ビューの番号は色の順）', async () => {
        const server = createTestServer(definition, { random: () => 0.9 });
        const [a, b] = await server.createRoom(['ホスト', 'ゲスト']);
        await a.send('start');
        const view = b.last('state').view;
        expect([view.you, view.current, view.myTurn]).toEqual([0, 0, true]);
        expect(view.players.map(p => p.name)).toEqual(['ゲスト', 'ホスト']);
        expect([a.last('state').view.you, a.last('state').view.myTurn]).toEqual([1, false]);
        await b.send('command', { command: { type: 'move', from: 'e2', to: 'e4' } });
        expect(a.last('state').view.current).toBe(1);
        expect(a.last('state').view.lastMove.seat).toBe(0);
        await b.send('command', { command: { type: 'resign' } });
        expect(a.last('state').view.winner).toBe(1);   // 黒（ホスト）の勝ち
    });

    it('駒落ちは、firstSeat に関係なく落とす側の決め方のまま（記録に whiteSeat を入れない）', () => {
        const players = [{ name: 'A' }, { name: 'B' }];
        const game = definition.create({ players, settings: { handicap: 'knight', giver: 'guest' }, firstSeat: 1, now: 0 });
        expect(game.options).toEqual({ handicap: 'knight', handicapSeat: 1 });
        expect(game.current).toBe(0);
    });
});
