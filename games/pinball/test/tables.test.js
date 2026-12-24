import { describe, it, expect } from 'vitest';
import { createRandom } from '../public/js/random.js';
import { createWorld, step } from '../public/js/physics.js';
import { replay } from '../public/js/game.js';
import { TABLE_IDS, TABLES, normalizeTable } from '../public/js/table.js';
import { statsKey } from '../public/js/stats.js';
import { playBot } from './helpers.js';

const NONE = { left: false, right: false };

describe('台', () => {
    it('3つある。知らない名前は基本。基本の成績の鍵は、今までのまま', () => {
        expect(TABLE_IDS).toEqual(['classic', 'side', 'roof']);
        expect(normalizeTable(undefined)).toBe('classic');
        expect(TABLE_IDS.map(statsKey)).toEqual(['stats', 'stats.side', 'stats.roof']);
    });

    it.each(TABLE_IDS)('%s：どこから落としても、何も押さなければ必ず下へ落ちる（挟まらない）', (id) => {
        const rand = createRandom(11);
        for (let n = 0; n < 80; n++) {
            const world = createWorld(id);
            Object.assign(world.ball, { x: 30 + rand() * 310, y: 90 + rand() * 360, vx: (rand() - 0.5) * 600, vy: (rand() - 0.5) * 600, held: false });
            let drained = false;
            for (let t = 0; t < 120 * 90 && !drained; t++) drained = step(world, NONE, rand);
            expect(drained, `n=${n} (${world.ball.x.toFixed(1)}, ${world.ball.y.toFixed(1)})`).toBe(true);
        }
    });

    it.each(TABLE_IDS)('%s：記録から同じ結果を作り直せる', (id) => {
        const played = playBot(8, { maxTicks: 120 * 40, table: id });
        const again = replay(8, played.log, { maxTicks: played.tick, table: id });
        expect(again.score).toBe(played.score);
        expect(again.world.ball).toEqual(played.world.ball);
        expect(again.world.def).toBe(TABLES[id]);
    });
});
