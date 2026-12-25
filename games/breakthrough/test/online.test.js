import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { decide } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

// 共通の検査が使う「次の手」は、時間のかかる強いヒントでなく、やさしい強さの手で足りる（手が合法であることを確かめる検査なので）
const nextCommand = (game, seat) => (game.isOver() || game.current !== seat ? null : decide(createGameView(game, seat), 'easy'));

testOnline({ definition, suggest: nextCommand });

describe('オンライン対戦（ブレイクスルー）', () => {
    it('2人目は席1になり、先手（橙）の席はランダムに決まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['だいだい', 'むらさき']);
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        // 先手は橙の席。橙の席が手番で、盤は8×8
        expect(viewA.current).toBe(viewA.orangeSeat);
        expect(viewA.size).toBe(8);
        expect(viewA.myTurn).toBe(viewA.current === 0);
        expect(viewB.myTurn).toBe(viewB.current === 1);
        expect(viewA.moves.length).toBeGreaterThan(0);
    });

    it('ロビーに戻って始め直すと、先手を改めて引く（席順は変わらない）', async () => {
        const pairs = [];
        for (let seed = 1; seed <= 8; seed++) {
            const server = createTestServer(definition, { seed });
            const [a] = await server.createRoom(['だいだい', 'むらさき']);
            await a.send('start');
            const first = a.last('state').view;
            await a.send('backToLobby');
            await a.send('start');
            const second = a.last('state').view;
            expect(second.players.map(p => p.name)).toEqual(['だいだい', 'むらさき']);
            expect(second.current).toBe(second.orangeSeat);
            pairs.push([first.current, second.current]);
        }
        expect(pairs.some(([first, second]) => first !== second)).toBe(true);
    });

    it('ロビーで盤を6×6にして始めると、6×6で対戦できる。先手が動かすと、後手に反映される', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['だいだい', 'むらさき']);
        await a.send('setSettings', { settings: { size: '6' } });
        expect(b.last('lobby').settings).toEqual({ size: '6', move: 'pawn', swap: 'off', level: 'normal', clock: 'none' });
        await a.send('start');
        const first = a.last('state').view.orangeSeat === 0 ? a : b;
        const second = first === a ? b : a;
        expect(first.last('state').view.size).toBe(6);
        const move = first.last('state').view.moves[0];
        // 後手は先手の番に動かせない
        await second.send('command', { command: { type: 'move', from: 1, to: 7 } });
        expect(second.last('error')).toBeTruthy();
        await first.send('command', { command: { type: 'move', from: move.from, to: move.to } });
        const view = second.last('state').view;
        expect(view.ply).toBe(1);
        expect(view.myTurn).toBe(true);
        expect(view.board[move.to]).toBe(1);
    });
});
