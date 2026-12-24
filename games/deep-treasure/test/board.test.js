import { test, expect } from 'vitest';
import { message } from '../public/js/board.js';
import { DIVE_MAX } from '../public/js/game.js';

test('最後の札では、これ以上探れないことを出す', () => {
    const view = { phase: 'decide', dive: { count: DIVE_MAX, card: { t: 0, v: 1 } } };
    expect(message({ view, can: true, sel: {} })).toContain('枚目で終わり');
    expect(message({ view: { ...view, dive: { count: 1, card: { t: 0, v: 1 } } }, can: true, sel: {} })).toContain('さらに探る');
});
