import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSample, checkSample, parseArgs, pack } from './save-samples.mjs';

// 数を足すだけの、小さなゲーム
const definition = {
    minPlayers: 2,
    create: () => ({ commands: [] }),
    persist: (game) => ({ commands: game.commands }),
    restore: (saved) => ({ commands: saved.commands.filter((c) => c === 1) }),
    view: (game) => ({ total: game.commands.length }),
    isOver: (game) => game.commands.length >= 10,
    cpu: { step: (game) => game.commands.push(1) > 0 }
};

test('途中の見本を作り、開いて1手進める', () => {
    const sample = makeSample(definition, { seed: 1, date: '2026-01-01' });
    assert.ok(sample.saved.commands.length > 0 && sample.saved.commands.length < 10);
    assert.equal(checkSample(definition, sample), null);
    assert.match(checkSample(definition, { ...sample, saved: { commands: [1, 2] } }), /記録が減る/);
    assert.match(checkSample(definition, { ...sample, saved: {} }), /例外/);
});

test('引数と大きさ', () => {
    assert.deepEqual(parseArgs(['--make', 'go']), { make: true, add: false, games: ['go'] });
    assert.throws(() => parseArgs(['--add']));
    assert.ok(pack({ b: [], a: [] }).length < 100);
});
