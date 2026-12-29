import { describe, it, expect, vi } from 'vitest';

vi.mock('../public/js/cpu-player.js', async (load) => {
    const actual = await load();
    return { ...actual, runCpuStep: vi.fn(actual.runCpuStep) };
});

const { runCpuStep, ONLINE_STRONG, PROFILES } = await import('../public/js/cpu-player.js');
const { default: definition } = await import('../server/src/game-definition.js');

describe('オンラインの CPU', () => {
    it('サーバーの「つよい」の1手は、試し打ちを減らした設定で打つ', () => {
        expect(ONLINE_STRONG.search.steps).toBeLessThan(PROFILES.strong.search.steps);
        const game = definition.create({ players: [{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], settings: { cpuLevel: 'strong' }, random: () => 0 });
        const seat = game.actors()[0];
        expect(definition.cpu.step(game)).toBeTruthy();
        expect(runCpuStep).toHaveBeenCalledWith(game, seat, ONLINE_STRONG);
    });
});
