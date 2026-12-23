import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { decide } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

// 共通の検査が使う「次の手」は、時間のかかる強いヒントでなく、やさしい強さの手で足りる（手が合法であることを確かめる検査なので）
const nextCommand = (game, seat) => (game.isOver() || game.current !== seat ? null : decide(createGameView(game, seat), 'easy'));

testOnline({ definition, suggest: nextCommand });

describe('オンライン対戦（コナネ）', () => {
    it('2人目は席1になり、黒（先手）の席はランダムに決まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        // 黒の席が手番で、最初は取り除く段階、盤は 6×6
        expect(viewA.current).toBe(viewA.firstSeat);
        expect(viewA.phase).toBe('open1');
        expect(viewA.size).toBe(6);
        expect(viewA.myTurn).toBe(viewA.current === 0);
        expect(viewB.myTurn).toBe(viewB.current === 1);
        expect(viewA.removable.length).toBe(4);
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

    it('ロビーで 8×8 にして始めると、8×8 で対戦できる。取り除き・動きが、相手に反映される', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('setSettings', { settings: { size: '8' } });
        expect(b.last('lobby').settings).toEqual({ size: '8', level: 'normal', clock: 'none' });
        await a.send('start');
        const black = a.last('state').view.firstSeat === 0 ? a : b;
        const white = black === a ? b : a;
        expect(black.last('state').view.size).toBe(8);
        const gap = black.last('state').view.removable[0];
        // 白は黒の番に取り除けない
        await white.send('command', { command: { type: 'remove', sq: 1 } });
        expect(white.last('error')).toBeTruthy();
        await black.send('command', { command: { type: 'remove', sq: gap } });
        let view = white.last('state').view;
        expect(view.phase).toBe('open2');
        expect(view.board[gap]).toBe(0);
        expect(view.myTurn).toBe(true);
        await white.send('command', { command: { type: 'remove', sq: view.removable[0] } });
        view = black.last('state').view;
        expect(view.phase).toBe('play');
        expect(view.myTurn).toBe(true);
        const move = view.moves[0];
        await black.send('command', { command: { type: 'move', from: move.from, to: move.to } });
        view = white.last('state').view;
        expect(view.ply).toBe(3);
        expect(view.board[move.to]).toBe(1);
    });
});
