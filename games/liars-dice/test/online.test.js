import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ライアーズダイス）', () => {
    it('自分のサイコロだけが届き、ほかの人のサイコロの目は届かない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('start');
        const view = b.last('state').view;
        expect(view.seat).toBe(1);
        expect(view.myDice).toHaveLength(5);
        expect(view.players.map(p => p.count)).toEqual([5, 5, 5]);
        expect(JSON.stringify(view.players)).not.toContain('dice');
        expect(JSON.stringify(view)).not.toContain('seed');
    });

    it('ロビーの「1の目」の設定が、対戦に引き継がれる', async () => {
        for (const [value, wild] of [['off', false], ['on', true]]) {
            const server = createTestServer(definition);
            const [a] = await server.createRoom(['あお', 'みどり']); // 人間は2人必要（CPU は人数合わせ）
            await a.send('addCpu');
            await a.send('setSettings', { settings: { wild: value } });
            await a.send('start');
            expect(a.last('state').view.wild).toBe(wild);
        }
    });
});
