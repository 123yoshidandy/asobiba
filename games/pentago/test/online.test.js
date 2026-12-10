import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

// 共通のテストは、ヒント（suggest：つよい）で終局まで打つ。1手に最大 0.5 秒ほどかかるので、時間に余裕を持たせる
testOnline({ definition, suggest });

describe('オンライン対戦（ペンタゴ）', () => {
    it('2人目は席1になり、先手（黒）の席はランダムに決まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        expect(viewA.current).toBe(viewA.firstSeat);
        expect(viewA.moves.length).toBe(36);
        expect(viewA.myTurn).toBe(viewA.current === 0);
        expect(viewB.myTurn).toBe(viewB.current === 1);
    });

    it('置いて回した手が、相手の端末のビューに届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('start');
        const first = a.last('state').view.firstSeat === 0 ? a : b;
        const second = first === a ? b : a;
        await first.send('command', { command: { type: 'move', sq: 0, quad: 0, dir: 'cw' } });
        const view = second.last('state').view;
        expect(view.board[2]).toBe(1);
        expect(view.myTurn).toBe(true);
        expect(view.events.at(-1)).toMatchObject({ type: 'move', sq: 0, quad: 0, dir: 'cw' });
        // 先手は、後手の番には打てない
        await first.send('command', { command: { type: 'move', sq: 5, quad: 1, dir: 'ccw' } });
        expect(first.last('error')).toBeTruthy();
    });

    it('ロビーに戻って始め直すと、先手を改めて引く（席順は変わらない）', async () => {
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
});
