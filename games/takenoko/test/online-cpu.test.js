import { describe, it, expect, vi } from 'vitest';

vi.mock('../public/js/cpu-player.js', async (importOriginal) => {
    const original = await importOriginal();
    return { ...original, runCpuStep: vi.fn(original.runCpuStep) };
});

const { runCpuStep, onlineStyle, ONLINE_STYLES, CPU_STYLES } = await import('../public/js/cpu-player.js');
const { default: definition } = await import('../server/src/game-definition.js');
const { default: Game } = await import('../public/js/game.js');

describe('オンラインの CPU（タケノコ）', () => {
    it('サーバーは、試し打ちを減らした設定で CPU を進める', () => {
        expect(ONLINE_STYLES.strong.rollout.budget).toBeLessThan(CPU_STYLES.strong.rollout.budget);
        const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 5 });
        game.cpuLevel = 'strong';
        definition.cpu.step(game);
        expect(runCpuStep).toHaveBeenLastCalledWith(game, ONLINE_STYLES.strong);
        expect(game.commands.length).toBe(1);
    });

    it('CPU が3人の部屋では、さらに減らす', () => {
        const game = new Game([{ name: 'a' }, { name: 'b', isCPU: true }, { name: 'c', isCPU: true }, { name: 'd', isCPU: true }], { seed: 5 });
        expect(onlineStyle(game, 'strong').rollout.budget).toBeLessThan(ONLINE_STYLES.strong.rollout.budget);
    });
});
