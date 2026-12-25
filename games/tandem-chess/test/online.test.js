import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（タンデムチェス）', () => {
    it('CPU の強さを選んで4席で始め、抜けた席は CPU が続ける', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { level: 'strong' } });
        expect(b.last('lobby').settings).toEqual({ level: 'strong' });
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('start');
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.players.map(p => p.team)).toEqual([0, 1, 0, 1]);
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.players[2].cpuLevel).toBe('strong');
    });

    it('勝った組の2つの席を結果にする', () => {
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }], random: () => 0.5, settings: {} });
        expect(definition.result(game)).toBe(null);
        game.finish(1, 'mate', 0);
        expect(definition.result(game)).toEqual({ winners: [1, 3] });
    });
});
