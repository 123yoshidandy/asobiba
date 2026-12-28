import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest, LEVELS } from '../public/js/cpu-player.js';

// ここで確かめるのは部屋の流れで、手の強さではない。このファイルの中だけ、ヒント（つよい）の読みを浅くする
Object.assign(LEVELS.strong, { depth: 2, maxDepth: 2, nodeLimit: 3000, exact: 6, exactLimit: 20000 });

testOnline({ definition, suggest });

describe('オンライン対戦（リバーシ）', () => {
    it('2人目は席1になり、先手（黒）の席はランダムに決まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        // 先手は黒の席。黒の席が手番で、置けるマスは4つ
        expect(viewA.current).toBe(viewA.blackSeat);
        expect(viewA.moves.length).toBe(4);
        expect(viewA.myTurn).toBe(viewA.current === 0);
        expect(viewB.myTurn).toBe(viewB.current === 1);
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
            expect(second.current).toBe(second.blackSeat);
            pairs.push([first.current, second.current]);
        }
        // 8組のうち、少なくとも1組は初戦と再戦で先手が違う（毎回引き直している証拠）
        expect(pairs.some(([first, second]) => first !== second)).toBe(true);
    });
});
