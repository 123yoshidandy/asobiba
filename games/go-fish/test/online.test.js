import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ゴーフィッシュ）', () => {
    it('手札は本人の分だけ届く。山札の中身は、どの席にも届かない', async () => {
        const server = createTestServer(definition, { random: () => 0 }); // 先手のくじを席0（人）にする（CPU が先手だと、見る前に手が進む）
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('start');
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.hand.length).toBe(5);
        expect(view.pond).toBeUndefined();
        expect(view.pondCount).toBe(52 - 15);
        view.players.forEach(p => expect(p.hand).toBeUndefined());
        expect(view.events[0].hand).toEqual(view.hand);
    });
});
