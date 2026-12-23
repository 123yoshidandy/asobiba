import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { gives, capturingEdges } from '../public/js/rules.js';

describe('ふつうの見落とし', () => {
    it('ときどき3辺目を作るが、取れる四角は必ず取る', () => {
        let slips = 0;
        for (let seed = 1; seed <= 20; seed++) {
            const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed, size: 4 });
            while (!game.isOver()) {
                const before = game.state;
                const captures = capturingEdges(before);
                const safe = game.legalActions().some(a => gives(before, a.e) === 0);
                runCpuStep(game, game.current, PROFILES.normal);
                const drawn = game.commands.at(-1).command.e;
                if (captures.length) expect(captures).toContain(drawn);
                else if (safe && gives(before, drawn) > 0) slips++;
            }
        }
        expect(slips).toBeGreaterThan(0);
    });
});
