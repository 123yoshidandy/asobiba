import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest, LEVELS } from '../public/js/cpu-player.js';

// 共通のテストは、ヒント（suggest：つよい）で終局まで打つ。1手に最大 0.5 秒ほどかかるので、時間に余裕を持たせる
// ここで確かめるのは部屋の流れで、手の強さではない。このファイルの中だけ、ヒント（つよい）の読みを浅くする
Object.assign(LEVELS.strong, { depth: 1, rootQueens: 6, rootLimit: 6, endgame: undefined });

testOnline({ definition, suggest });

describe('オンライン対戦（アマゾン）', () => {
    it('2人目は席1になり、先手（朱）の席はランダムに決まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        expect(viewA.current).toBe(viewA.firstSeat);
        expect(viewA.size).toBe(10);
        expect(viewA.myTurn).toBe(viewA.current === 0);
        expect(viewB.myTurn).toBe(viewB.current === 1);
    });

    it('動かして矢を撃った手が、相手の端末のビューに届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('start');
        const first = a.last('state').view.firstSeat === 0 ? a : b;
        const second = first === a ? b : a;
        await first.send('command', { command: { type: 'move', from: 93, to: 63, arrow: 36 } });
        const view = second.last('state').view;
        expect(view.board[63]).toBe(1);
        expect(view.board[36]).toBe(3);
        expect(view.myTurn).toBe(true);
        expect(view.events.at(-1)).toMatchObject({ type: 'move', from: 93, to: 63, arrow: 36 });
        // 先手は、後手の番には打てない
        await first.send('command', { command: { type: 'move', from: 96, to: 66, arrow: 39 } });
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
