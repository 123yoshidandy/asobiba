import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ミニブリッジ）', () => {
    it('自分の手札とダミーだけが届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('start');
        const view = b.last('state').view;
        expect(view.hand.length).toBe(13);
        // 始めた直後に、CPU の宣言者がダミーの札を出していることがある
        const played = view.trick.filter(play => (play.seat ?? play.player) === view.dummy).length;
        expect(view.dummyHand.length + played).toBe(13);
        expect(JSON.stringify(view)).not.toContain('"hands"');
    });
});
