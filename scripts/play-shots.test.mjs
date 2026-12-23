import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseShotArgs, chooseStop, describeProblems, formatShots } from './play-shots-rules.mjs';

const players = [{ isCPU: false }, { isCPU: true }];
const turns = (n) => Array.from({ length: n }, (_, i) => ({ playerId: i % 2 }));

test('引数は、あるゲームの名前と --out・--site だけ', () => {
    assert.deepEqual(parseShotArgs(['games/go/', 'chess', 'go', '--out', 'x'], ['chess', 'go']), { games: ['go', 'chess'], out: 'x', site: null });
    assert.throws(() => parseShotArgs(['none'], ['go']), /ゲームがありません/);
    assert.throws(() => parseShotArgs([], ['go']), /1つ以上/);
    assert.throws(() => parseShotArgs(['--x'], ['go']), /知らない引数/);
});

test('切る場所は、次がもとの人の席になる、割合に近い番の切れ目', () => {
    assert.deepEqual(chooseStop(turns(20), players, 0.5), { cut: 10, human: 0 });
    assert.deepEqual(chooseStop(turns(20), players, 0.9), { cut: 18, human: 0 });
});

test('もとの人の席の番が近くになければ、ほかの席にする', () => {
    const commands = [{ playerId: 0 }, ...Array.from({ length: 19 }, () => ({ playerId: 1 }))];
    assert.deepEqual(chooseStop(commands, players, 0.5), { cut: 1, human: 1 });
});

test('決められないときは理由', () => {
    assert.ok(chooseStop(turns(10), [players[0]], 0.5).reason);
    assert.ok(chooseStop([], players, 0.5).reason);
    assert.ok(chooseStop([{}, {}, {}], players, 0.5).reason);
});

test('測った値を問題の文にする', () => {
    const viewport = { width: 375, height: 548 };
    assert.deepEqual(describeProblems({ scrollWidth: 375, buttons: [], texts: [] }, viewport), []);
    const found = describeProblems({ scrollWidth: 400, buttons: [{ axis: 'x', label: 'パス' }, { axis: 'y', label: '投了' }], texts: [['黒', '白']] }, viewport);
    assert.equal(found.length, 4);
    assert.match(found[3], /「黒」と「白」/);
});

test('表では、区切りの記号と改行を消す', () => {
    const table = formatShots([{ game: 'go', scene: '50%', image: 'a.png', problems: ['x|y\nz'], note: '' }]);
    assert.ok(table.includes('| go | 50% | a.png | x／y z | - |'));
});
