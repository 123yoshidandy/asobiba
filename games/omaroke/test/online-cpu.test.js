import { describe, it, expect, vi } from 'vitest';
import { cpus } from './helpers.js';

vi.mock('../public/js/cpu-player.js', async (importOriginal) => {
    const original = await importOriginal();
    return { ...original, runCpuStep: vi.fn(original.runCpuStep) };
});

const { runCpuStep, ONLINE_ROLLOUT } = await import('../public/js/cpu-player.js');
const { default: definition } = await import('../server/src/game-definition.js');
const { default: Game } = await import('../public/js/game.js');

describe('オンラインの CPU（おまロケ）', () => {
    it('サーバーは、試し打ちをしない設定で CPU を進める', () => {
        expect(ONLINE_ROLLOUT).toBeNull(); // オンラインでは試し打ちをしない
        const game = new Game(cpus(4), { seed: 5, level: 'strong' });
        definition.cpu.step(game);
        expect(runCpuStep).toHaveBeenLastCalledWith(game, undefined, ONLINE_ROLLOUT);
        expect(game.commands.length).toBe(1);
    });

    it('人が全員脱落したら、試し打ちをしない', () => {
        const game = new Game([{ name: 'a' }, ...cpus(3)], { seed: 5, level: 'strong' });
        game.players[0].alive = false;
        definition.cpu.step(game);
        expect(runCpuStep).toHaveBeenLastCalledWith(game, undefined, null);
    });
});
