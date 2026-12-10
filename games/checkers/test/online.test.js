import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { decide } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

// 通しの試験は、速い「ふつう」の手で進める（つよいの読みは、cpu-player.test.js・hint.test.js で確かめる）
const pick = (game, seat) => (game.isOver() || game.current !== seat ? null : decide(createGameView(game, seat), 'normal'));

testOnline({ definition, pick });

describe('オンライン対戦（チェッカー）', () => {
    it('2人目は席1になり、先手（赤）の席はランダムに決まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'しろ']);
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        // 先手は赤の席。赤の席が手番で、指せる手は7つ
        expect(viewA.current).toBe(viewA.redSeat);
        expect(viewA.moves.length).toBe(7);
        expect(viewA.myTurn).toBe(viewA.current === 0);
        expect(viewB.myTurn).toBe(viewB.current === 1);
    });

    it('ロビーに戻って始め直すと、先手を改めて引く（席順は変わらない）', async () => {
        const pairs = [];
        for (let seed = 1; seed <= 8; seed++) {
            const server = createTestServer(definition, { seed });
            const [a] = await server.createRoom(['あか', 'しろ']);
            await a.send('start');
            const first = a.last('state').view;
            await a.send('backToLobby');
            await a.send('start');
            const second = a.last('state').view;
            expect(second.players.map(p => p.name)).toEqual(['あか', 'しろ']);
            expect(second.current).toBe(second.redSeat);
            pairs.push([first.current, second.current]);
        }
        // 8組のうち、少なくとも1組は初戦と再戦で先手が違う（毎回引き直している証拠）
        expect(pairs.some(([first, second]) => first !== second)).toBe(true);
    });
});
