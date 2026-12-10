import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { CELLS } from '../public/js/rules.js';

testOnline({ definition, suggest });

describe('オンライン対戦（超三目並べ）', () => {
    it('2人目は席1になり、先手（朱）の席はランダムに決まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        // 先手は朱の席。朱の席が手番で、打てるマスは盤の全部
        expect(viewA.current).toBe(viewA.xSeat);
        expect(viewA.moves.length).toBe(CELLS);
        expect(viewA.myTurn).toBe(viewA.current === 0);
        expect(viewB.myTurn).toBe(viewB.current === 1);
    });

    it('ロビーに戻って始め直すと、先手を改めて引く（席順は変わらない）', async () => {
        const pairs = [];
        for (let seed = 1; seed <= 8; seed++) {
            const server = createTestServer(definition, { seed });
            const [a] = await server.createRoom(['あか', 'あお']);
            await a.send('start');
            const first = a.last('state').view;
            await a.send('backToLobby');
            await a.send('start');
            const second = a.last('state').view;
            expect(second.players.map(p => p.name)).toEqual(['あか', 'あお']);
            expect(second.current).toBe(second.xSeat);
            pairs.push([first.current, second.current]);
        }
        // 8組のうち、少なくとも1組は初戦と再戦で先手が違う（毎回引き直している証拠）
        expect(pairs.some(([first, second]) => first !== second)).toBe(true);
    });

    it('先手が打つと、後手の画面には送り先の小盤だけが打てるマスとして出る。送り先以外は断られる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        const first = a.last('state').view.xSeat === 0 ? a : b;
        const second = first === a ? b : a;
        await first.send('command', { command: { type: 'place', sq: 9 * 4 + 2 } });
        const view = second.last('state').view;
        expect(view.myTurn).toBe(true);
        expect(view.forced).toBe(2);
        expect(view.moves).toEqual([18, 19, 20, 21, 22, 23, 24, 25, 26]);
        await second.send('command', { command: { type: 'place', sq: 0 } });
        expect(second.last('error')).toBeTruthy();
        await second.send('command', { command: { type: 'place', sq: 20 } });
        expect(first.last('state').view.forced).toBe(2);
        expect(first.last('state').view.myTurn).toBe(true);
    });
});
