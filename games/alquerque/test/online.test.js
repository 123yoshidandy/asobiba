import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { decide } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

// 共通の検査が使う「次の手」は、時間のかかる強いヒントでなく、やさしい強さの手で足りる（手が合法であることを確かめる検査なので）
const nextCommand = (game, seat) => (game.isOver() || game.current !== seat ? null : decide(createGameView(game, seat), 'easy'));

testOnline({ definition, suggest: nextCommand });

describe('オンライン対戦（アルケルク）', () => {
    it('2人目は席1になり、黒（先手）の席はランダムに決まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        expect(viewA.current).toBe(viewA.firstSeat);
        expect(viewA.myTurn).toBe(viewA.current === 0);
        expect(viewB.myTurn).toBe(viewB.current === 1);
        expect(viewA.moves.length).toBe(4);
    });

    it('ロビーに戻って始め直すと、黒を改めて引く（席順は変わらない）', async () => {
        const pairs = [];
        for (let seed = 1; seed <= 8; seed++) {
            const server = createTestServer(definition, { seed });
            const [a] = await server.createRoom(['くろ', 'しろ']);
            await a.send('start');
            const first = a.last('state').view;
            await a.send('backToLobby');
            await a.send('start');
            const second = a.last('state').view;
            expect(second.players.map(p => p.name)).toEqual(['くろ', 'しろ']);
            expect(second.current).toBe(second.firstSeat);
            pairs.push([first.current, second.current]);
        }
        expect(pairs.some(([first, second]) => first !== second)).toBe(true);
    });

    it('動きが相手に反映され、相手の番の操作は断られる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('start');
        const black = a.last('state').view.firstSeat === 0 ? a : b;
        const white = black === a ? b : a;
        const m = black.last('state').view.moves[0];
        await white.send('command', { command: { type: 'move', path: white.last('state').view.moves[0]?.path ?? [1, 2] } });
        expect(white.last('error')).toBeTruthy();
        await black.send('command', { command: { type: 'move', path: m.path } });
        const view = white.last('state').view;
        expect(view.ply).toBe(1);
        expect(view.board[m.to]).toBe(1);
        expect(view.myTurn).toBe(true);
        expect(view.lastMove.path).toEqual(m.path);
    });
});
