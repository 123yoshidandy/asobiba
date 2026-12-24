import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isStill } from '../public/js/render.js';

test('描き直さないのは、一時停止中か終わったあとで、光りなどが消えたときだけ', () => {
    const calm = { paused: false, phase: 'play', shake: 0, flash: [] };
    assert.equal(isStill(calm), false);
    assert.equal(isStill({ ...calm, paused: true }), true);
    assert.equal(isStill({ ...calm, phase: 'over' }), true);
    assert.equal(isStill({ ...calm, paused: true, shake: 2 }), false);
    assert.equal(isStill({ ...calm, phase: 'over', flash: [{ y: 1, k: 1 }] }), false);
});
