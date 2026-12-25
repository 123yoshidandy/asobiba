import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（まわり将棋）', () => {
    it('ロビーで決めた設定で始まり、ビューにシードがない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { course: 'short', sleep: 'off', again: 'on' } });
        expect(b.last('lobby').settings).toEqual({ course: 'short', sleep: 'off', corner: 'on', again: 'on' });
        await a.send('start');
        const view = b.last('state').view;
        expect(view.course).toBe('short');
        expect(view.rules).toEqual({ sleep: false, corner: true, again: true });
        expect(view.you).toBe(1);
        expect(JSON.stringify(view)).not.toContain('seed');
    });

    it('全員 CPU なら最後まで進み、保存から戻せる', () => {
        const game = definition.create({ players: [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], random: () => 0.3, settings: definition.settings.defaults() });
        let steps = 0;
        while (!definition.isOver(game) && steps++ < 5000) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.restore(structuredClone(definition.persist(game))).winners).toEqual(game.winners);
    });
});
