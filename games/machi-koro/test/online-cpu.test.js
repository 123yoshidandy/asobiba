import { describe, it, expect, vi } from 'vitest';

vi.mock('../public/js/cpu-player.js', async (load) => {
    const actual = await load();
    return { ...actual, runCpuStep: vi.fn(actual.runCpuStep) };
});

const { runCpuStep, ONLINE_SEARCH, SEARCH } = await import('../public/js/cpu-player.js');
const { default: definition } = await import('../server/src/game-definition.js');

describe('オンラインの CPU', () => {
    it('サーバーの1手は、試し打ちを減らした設定で打つ', () => {
        expect(ONLINE_SEARCH.steps).toBeLessThan(SEARCH.steps);
        const game = definition.create({ players: [{ name: 'a', isCPU: true }, { name: 'b' }], settings: { cpuLevel: 'strong' }, random: () => 0 });
        expect(definition.cpu.step(game)).toBeTruthy();
        expect(runCpuStep).toHaveBeenCalledWith(game, 0, undefined, ONLINE_SEARCH);
    });
});
