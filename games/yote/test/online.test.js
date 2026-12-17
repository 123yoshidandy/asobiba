import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { decide } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

// 通しの試験は、1局に何百手もあり、1手を何度も選ばせるので、読みの浅いふつうの CPU で打たせる（つよいは1手100ms 台）
const pick = (game, seat) => (game.isOver() || game.current !== seat ? null : decide(createGameView(game, seat), 'normal'));

testOnline({ definition, pick });

describe('オンライン対戦（ヨテ）', () => {
    it('2人目は席1になり、先手（白）の席はランダムに決まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['しろ', 'くろ']);
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        // 先手は白の席。白の席が手番で、置けるマスは30（盤は空）
        expect(viewA.current).toBe(viewA.firstSeat);
        expect(viewA.legal.place).toHaveLength(30);
        expect(viewA.step).toBe('act');
        expect(viewA.myTurn).toBe(viewA.current === 0);
        expect(viewB.myTurn).toBe(viewB.current === 1);
    });

    it('ロビーに戻って始め直すと、先手を改めて引く（席順は変わらない）', async () => {
        const pairs = [];
        for (let seed = 1; seed <= 8; seed++) {
            const server = createTestServer(definition, { seed });
            const [a] = await server.createRoom(['しろ', 'くろ']);
            await a.send('start');
            const first = a.last('state').view;
            await a.send('backToLobby');
            await a.send('start');
            const second = a.last('state').view;
            expect(second.players.map(p => p.name)).toEqual(['しろ', 'くろ']);
            expect(second.current).toBe(second.firstSeat);
            pairs.push([first.current, second.current]);
        }
        // 8組のうち、少なくとも1組は初戦と再戦で先手が違う（毎回引き直している証拠）
        expect(pairs.some(([first, second]) => first !== second)).toBe(true);
    });
});
