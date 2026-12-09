import { describe, it, expect } from 'vitest';
import { SETUPS, playScene } from '../public/js/help-pictures.js';
import { findGroups } from '../public/js/game.js';

describe('遊び方の図', () => {
    for (const [name, setup] of Object.entries(SETUPS)) {
        it(`${name}：入れ替える前は並んでいなくて、ルールどおりに消える・特別な和菓子ができる`, () => {
            const cols = setup.rows[0].length;
            expect(findGroups(setup.rows.flat(), cols, setup.rows.length)).toEqual([]);
            const scene = playScene(setup);
            expect(scene.gone).toHaveLength(setup.expect.cleared);
            expect(scene.spawns[0]?.special ?? 0).toBe(setup.expect.special);
        });
    }
});
