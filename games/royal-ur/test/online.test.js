import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ロイヤル・ゲーム・オブ・ウル）', () => {
    it('ロビーで決めた駒の数で始まり、シードは届かない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'しろ']);
        await a.send('setSettings', { settings: { pieces: '4' } });
        await a.send('start');
        const views = [a, b].map(x => x.last('state').view);
        expect(views.map(v => v.seat)).toEqual([0, 1]);
        expect(views[0].options).toEqual({ pieces: 4 });
        expect(JSON.stringify(views)).not.toContain('seed');
    });
});
