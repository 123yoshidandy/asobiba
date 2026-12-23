import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSave, chooseCut, buildSave, buildSoloSave, hasFinishHook, withLevel, staticSkipReason, judge, judgeTitle, titleSizes, titleSheet, formatMarkdown, MAX_TAIL } from './end-check-rules.mjs';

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

test('chooseCut：shortest は、残りがいちばん短い席にする', () => {
    assert.deepEqual(chooseCut(by(0, 1, 2, 0, 1, 2), players, { shortest: true }), { cut: 5, human: 1 });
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

test('buildSave：協力ゲームの「全員を操作」は、仲間を CPU に任せる形にする', () => {
    const save = (mode) => buildSave({ players, commands: [], mode }, by(0, 1, 2), { cut: 2, human: 1 }, 'easy');
    assert.equal(save('all').mode, 'team');
    assert.equal(save('round').mode, 'round');
});

test('buildSoloSave：最後の入力の手前で切る', () => {
    const { data, input } = buildSoloSave({ mode: 'free' }, ['a', 'b', 'c']);
    assert.deepEqual(data, { setup: { mode: 'free' }, commands: [{ type: 'input', t: 0, input: 'a' }, { type: 'input', t: 1, input: 'b' }], t: 2 });
    assert.equal(input, 'c');
    assert.ok(buildSoloSave({}, []).reason);
});

test('hasFinishHook：進める口を持つか', () => {
    assert.ok(hasFinishHook('window.__app = ui;\nui.debugSolve = (leave = 0) => {};'));
    assert.ok(hasFinishHook('ui.debugFill = (leave = 0) => {};'));
    assert.ok(!hasFinishHook('ui.debugStep = (n = 1) => {};'));
});

test('staticSkipReason', () => {
    assert.equal(staticSkipReason({ hasController: false, hasSolo: true, hasStart: true }), null);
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

const button = (index, y) => ({ label: `#b${index}`, rect: { x: 10, y, width: 200, height: 48 }, inView: true, reachable: true, covered: null, index, related: [] });
const title = ({ resume = button(0, 100), start = button(1, 200), width = 375, height = 548 } = {}) => ({
    viewport: { width: 375, height: 548 },
    scroll: { width, height },
    elements: { resume: resume ? [resume] : [], start: [start] },
    inDialog: {},
    interactive: [resume, start].filter(Boolean).map((el) => ({ index: el.index, label: el.label, rect: el.rect, top: true }))
});

test('judgeTitle：問題がなければ OK。もともと縦にはみ出すタイトルは数えない', () => {
    assert.equal(judgeTitle([{ saved: title(), plain: title() }]).status, 'ok');
    assert.equal(judgeTitle([{ saved: title({ height: 700 }), plain: title({ height: 620 }) }]).status, 'ok');
});

test('judgeTitle：横のはみ出し・新しい縦のはみ出し・重なり・覆い・「続きから」がないのは NG', () => {
    const fail = (saved) => judgeTitle([{ saved, plain: title() }]);
    assert.match(fail(title({ width: 420 })).reason, /375×548/);
    assert.match(fail(title({ height: 600 })).reason, /縦にはみ出す/);
    assert.match(fail(title({ start: button(1, 120) })).reason, /重なる/);
    assert.match(fail(title({ resume: { ...button(0, 100), covered: '#x' } })).reason, /覆われている/);
    assert.equal(fail(title({ resume: null })).status, 'fail');
});

test('titleSizes：向きごとに、ふつうのスマホと小さいスマホ', () => {
    assert.deepEqual(titleSizes('portrait')[1], { width: 375, height: 548 });
    assert.deepEqual(titleSizes('landscape')[1], { width: 667, height: 375 });
});

test('titleSheet：NG を先に並べる', () => {
    const html = titleSheet([{ game: 'a', status: 'ok', reason: '', src: 'a.png' }, { game: 'b', status: 'fail', reason: '<x>', src: 'b.png' }]);
    assert.ok(html.indexOf('b.png') < html.indexOf('a.png'));
    assert.match(html, /&lt;x&gt;/);
});
