import { describe, it, expect, vi } from 'vitest';

vi.mock('../public/js/cpu-player.js', async (importOriginal) => {
    const original = await importOriginal();
    return { ...original, runCpuStep: vi.fn(original.runCpuStep) };
});

const { runCpuStep, ONLINE_SEARCH, SEARCH } = await import('../public/js/cpu-player.js');
const { default: definition } = await import('../server/src/game-definition.js');
const { default: Game } = await import('../public/js/game.js');

describe('オンラインの CPU（シーソルト＆ペーパー）', () => {
    it('サーバーは、試し打ちを減らした設定で CPU を進める', () => {
        expect(ONLINE_SEARCH.steps).toBeLessThan(SEARCH.steps);
        const game = new Game([{ name: 'a', isCPU: true, cpuLevel: 'strong' }, { name: 'b', isCPU: true, cpuLevel: 'strong' }], { seed: 5 });
        definition.cpu.step(game);
        expect(runCpuStep).toHaveBeenLastCalledWith(game, undefined, undefined, ONLINE_SEARCH);
        expect(game.commands.length).toBe(1);
    });
});
