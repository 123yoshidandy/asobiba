import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { CELLS } from '../public/js/rules.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ヘックス）', () => {
    it('2人目は席1になり、先手（赤）の席はランダムに決まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        // 先手は赤の席。赤の席が手番で、置けるマスは盤の全部
        expect(viewA.current).toBe(viewA.redSeat);
        expect(viewA.moves.length).toBe(CELLS);
        expect(viewA.myTurn).toBe(viewA.current === 0);
        expect(viewB.myTurn).toBe(viewB.current === 1);
        expect(viewA.swapEnabled).toBe(false);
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
            expect(second.current).toBe(second.redSeat);
            pairs.push([first.current, second.current]);
        }
        // 8組のうち、少なくとも1組は初戦と再戦で先手が違う（毎回引き直している証拠）
        expect(pairs.some(([first, second]) => first !== second)).toBe(true);
    });

    it('ロビーでスワップを「あり」にして始めると、後手が1手目のあとにスワップできる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('setSettings', { settings: { swap: 'on' } });
        expect(b.last('lobby').settings).toEqual({ swap: 'on', blind: 'off', size: '11', shape: 'rhombus', rex: 'off', level: 'normal', clock: 'none' });
        await a.send('start');
        const first = a.last('state').view.redSeat === 0 ? a : b;
        const second = first === a ? b : a;
        expect(first.last('state').view.swapEnabled).toBe(true);
        await first.send('command', { command: { type: 'place', sq: 60 } });
        expect(second.last('state').view.canSwap).toBe(true);
        // 先手は、後手の番にスワップできない
        await first.send('command', { command: { type: 'swap' } });
        expect(first.last('error')).toBeTruthy();
        await second.send('command', { command: { type: 'swap' } });
        const view = second.last('state').view;
        expect(view.swapped).toBe(true);
        expect(view.redSeat).toBe(second === a ? 0 : 1);
        // 次は元の先手（青）の番
        expect(first.last('state').view.myTurn).toBe(true);
    });
});
