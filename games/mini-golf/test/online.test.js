import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';

// 席の今の手：ふつうの強さの CPU の打ち方（ヒントは、つよいの読みで時間がかかるので、共通の検査では使わない）
const pick = (game, seat) => chooseCpuCommand(game, seat, PROFILES.normal);

testOnline({ definition, pick });
testOnline({ definition, pick, humans: 3 });

describe('オンライン対戦（ミニゴルフ）', () => {
    it('ロビーで決めた設定で始まり、打った軌道は全員に同じに届く', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'あか', 'きみ']);
        await a.send('setSettings', { settings: { level: 'easy' } });
        expect(b.last('lobby').settings).toEqual({ level: 'easy', holes: 9 });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.level).toBe('easy');
        const views = [a, b, c].map(x => x.last('state').view);
        expect(views.map(v => v.seat)).toEqual([0, 1, 2]);
        expect(new Set(views.map(v => v.current)).size).toBe(1);
        const mover = [a, b, c][views[0].current];
        await mover.send('command', { command: { type: 'shot', angle: 0, power: 0.5 } });
        const after = [a, b, c].map(x => x.last('state').view);
        const shots = after.map(v => v.events.find(e => e.type === 'shot'));
        expect(shots.every(Boolean)).toBe(true);
        expect(new Set(shots.map(s => JSON.stringify(s.path))).size).toBe(1);
        expect(JSON.stringify(after)).not.toContain('seed');
    });
});
