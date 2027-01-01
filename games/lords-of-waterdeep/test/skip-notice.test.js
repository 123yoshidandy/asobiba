import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { countNewSkips, skipText } from '../public/js/skip-notice.js';

describe('飛ばされた番の知らせ', () => {
    const line = (seat, text = '◯◯は置ける場所がなかった') => ({ seat, text });
    const view = (logs, logCount = logs.length) => ({ you: 0, logs, logCount });

    it('自分の新しい分だけを数える（ほかの席と、見終わった分は数えない）', () => {
        const logs = [line(0), line(1), line(0, '◯◯は宿に置いた'), line(0), line(0)];
        expect(countNewSkips(view(logs), 0)).toBe(3);
        expect(countNewSkips(view(logs), 1)).toBe(2);
        expect(countNewSkips(view(logs), 5)).toBe(0);
        // つなぎ直して途中からの記録だけが届いても、通し番号で数える
        expect(countNewSkips(view(logs.slice(3), 5), 4)).toBe(1);
        expect(countNewSkips({ ...view(logs), you: null }, 0)).toBe(0);
    });

    it('2回以上は1つの文にまとめる', () => {
        expect(skipText(1)).toBe('置ける場所がないので、あなたの番を飛ばしました');
        expect(skipText(2)).toContain('（2回）');
    });

    it('実際の対局の記録の文を読み取れる', () => {
        const players = Array.from({ length: 5 }, (_, i) => ({ name: `P${i}`, isCPU: true, cpuLevel: 'normal' }));
        let found = 0;
        for (let seed = 1000; seed < 1040 && !found; seed++) {
            const game = new Game(players, { seed });
            while (!game.isOver() && runCpuStep(game)) {
                const seat = game.logs.findLast(l => l.text.includes('置ける場所がなかった'))?.seat;
                if (seat === undefined) continue;
                found = countNewSkips(createGameView(game, seat), 0);
                break;
            }
        }
        expect(found).toBeGreaterThan(0);
    });
});
