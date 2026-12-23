import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ブタのしっぽ）', () => {
    it('輪の札の中身は、めくるまでだれにも届かない', async () => {
        const server = createTestServer(definition, { random: () => 0 }); // 先手のくじを席0（人）にする（CPU が先手だと、見る前に手が進む）
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('start');
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.ring.length).toBe(52);
        expect(view.ring.every(on => on === true)).toBe(true);
        expect(JSON.stringify(view)).not.toMatch(/"[A2-9TJQK][SHDC]"/);
    });
});
