import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';

testOnline({ definition });
// 3人の部屋でも、人どうしで終局まで遊べる
testOnline({ definition, humans: 3 });

describe('オンライン対戦（ブタ）', () => {
    it('自分の番の人だけがめくれる。順番でない人の操作は断られる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        const turn = a.last('state').view.turn;
        const [mover, waiting] = turn === 0 ? [a, b] : [b, a];
        await waiting.send('command', { command: { type: 'play' } });
        expect(waiting.last('error')).toBeTruthy();
        await mover.send('command', { command: { type: 'play' } });
        expect(mover.last('state').view.plays).toBe(1);
        expect(waiting.last('state').view.plays).toBe(1);
    });

    it('手札の中身は、だれにも届かない（枚数だけ）。出した札は、全員に同じように届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        const turn = a.last('state').view.turn;
        await (turn === 0 ? a : b).send('command', { command: { type: 'play' } });
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(JSON.stringify(viewA)).not.toContain('"hand"');
        expect(viewA.players.map(p => p.count)).toEqual(viewB.players.map(p => p.count));
        expect(viewA.lastPlay).toEqual(viewB.lastPlay);
        expect(viewA.you).toBe(0);
        expect(viewB.you).toBe(1);
    });
});
