import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSave, chooseCut, buildSave, withLevel, staticSkipReason, judge, formatMarkdown, MAX_TAIL } from './end-check-rules.mjs';

const players = [{ name: 'a', isCPU: false }, { name: 'b', isCPU: true, cpuLevel: 'strong' }, { name: 'c', isCPU: true }];
const by = (...seats) => seats.map((playerId) => ({ playerId }));

test('findSave：commands の配列を持つ保存を選ぶ', () => {
    const found = findSave([['x.settings', '{"a":1}'], ['x.bad', '{'], ['x.save.broken', '{"commands":[]}'], ['x.save', '{"commands":[],"players":[]}']]);
    assert.equal(found.key, 'x.save');
    assert.equal(findSave([['k', 'null']]), null);
});

test('chooseCut：もとの人の席の最後の操作の直後で切る', () => {
    assert.deepEqual(chooseCut(by(0, 1, 2, 0, 1, 2), players), { cut: 4, human: 0 });
});

test('chooseCut：人の席が最後に打つときは、ほかの席のうち遅くまで打った席に替える', () => {
    assert.deepEqual(chooseCut(by(0, 1, 2, 0), players), { cut: 3, human: 2 });
});

test('chooseCut：残りが長いときは、人の席を替える', () => {
    const commands = by(0, ...Array(MAX_TAIL + 1).fill(1), 2, 1);
    assert.deepEqual(chooseCut(commands, players), { cut: commands.length - 1, human: 2 });
});

test('chooseCut：作れないときは理由を返す', () => {
    assert.ok(chooseCut(by(0), [players[0]]).reason);
    assert.ok(chooseCut([], players).reason);
    assert.ok(chooseCut(by(0), players.slice(0, 2)).reason);
});

test('withLevel：強さの名前だけを置き換える', () => {
    const data = withLevel({ level: 'strong', options: { level: 3 }, players }, 'easy');
    assert.equal(data.level, 'easy');
    assert.equal(data.options.level, 3);
    assert.equal(data.players[1].cpuLevel, 'easy');
});

test('buildSave：切った記録と、人の席だけを人にする', () => {
    const data = buildSave({ players, commands: [] }, by(0, 1, 2), { cut: 2, human: 1 }, 'easy');
    assert.equal(data.commands.length, 2);
    assert.deepEqual(data.players.map((p) => p.isCPU), [true, false, true]);
});

test('staticSkipReason', () => {
    assert.ok(staticSkipReason({ hasController: false, hasStart: true }));
    assert.ok(staticSkipReason({ hasController: true, hasStart: false }));
    assert.equal(staticSkipReason({ hasController: true, hasStart: true }), null);
});

test('judge', () => {
    assert.equal(judge({ over: true, resultShown: true, errors: [] }).status, 'ok');
    assert.equal(judge({ over: true, resultShown: false, errors: [] }).status, 'fail');
    assert.equal(judge({ over: false, resultShown: false, errors: ['例外：x'] }).status, 'fail');
    assert.equal(judge({ over: false, resultShown: false, errors: [] }).status, 'skip');
});

test('formatMarkdown：数と、対象外の理由ごとの一覧', () => {
    const text = formatMarkdown([{ game: 'a', status: 'ok', reason: '' }, { game: 'b', status: 'skip', reason: 'r' }, { game: 'c', status: 'skip', reason: 'r' }, { game: 'd', status: 'fail', reason: 'x|y' }]);
    assert.match(text, /4 本：OK 1・NG 1・対象外 2/);
    assert.match(text, /\| r \| 2 \| b c \|/);
    assert.match(text, /x／y/);
});
