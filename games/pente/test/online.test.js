import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { CELLS, CENTER } from '../public/js/rules.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ペンテ）', () => {
    it('2人目は席1になり、先手（黒）の席はランダムに決まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        // 先手は黒の席。黒の席が手番で、置けるマスは盤の全部（制限なし）
        expect(viewA.current).toBe(viewA.blackSeat);
        expect(viewA.moves.length).toBe(CELLS);
        expect(viewA.myTurn).toBe(viewA.current === 0);
        expect(viewB.myTurn).toBe(viewB.current === 1);
        expect(viewA.restrict).toBe('none');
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
        expect(pairs.some(([first, second]) => first !== second)).toBe(true);
    });

    it('ロビーで先手の制限を「あり」にして始めると、先手の1手目は中央だけ', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('setSettings', { settings: { restrict: 'tournament' } });
        expect(b.last('lobby').settings).toEqual({ restrict: 'tournament', level: 'normal', clock: 'none' });
        await a.send('start');
        const first = a.last('state').view.blackSeat === 0 ? a : b;
        const second = first === a ? b : a;
        expect(first.last('state').view.moves).toEqual([CENTER]);
        await first.send('command', { command: { type: 'place', sq: 0 } });
        expect(first.last('error')).toBeTruthy();
        await first.send('command', { command: { type: 'place', sq: CENTER } });
        expect(second.last('state').view.myTurn).toBe(true);
        expect(second.last('state').view.board[CENTER]).toBe(1);
    });

    it('石を挟んで取る手がサーバーでも通り、取った組がビューに出る', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('start');
        const black = a.last('state').view.blackSeat === 0 ? a : b;
        const white = black === a ? b : a;
        // 黒(9,5) 白(9,6) 黒(3,3) 白(9,7) 黒(9,8)：白の2つを挟んで取る
        const row = (r, c) => r * 19 + c;
        for (const [who, s] of [[black, row(9, 5)], [white, row(9, 6)], [black, row(3, 3)], [white, row(9, 7)], [black, row(9, 8)]]) {
            await who.send('command', { command: { type: 'place', sq: s } });
            expect(who.last('error')).toBeFalsy();
        }
        const view = black.last('state').view;
        expect(view.pairs[black === a ? 0 : 1]).toBe(1);
        expect(view.board[row(9, 6)]).toBe(0);
        expect(view.board[row(9, 7)]).toBe(0);
    });
});
