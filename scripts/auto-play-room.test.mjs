// 部屋を通すモード（scripts/auto-play-room.mjs）の純粋な部分のテスト
// 使い方: node --test scripts/auto-play-room.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wordsIn, settingVariants, roomCases, viewDiff, summaryTable, commandOf } from './auto-play-room.mjs';

test('ソースから、言葉と選択肢の値を拾う', () => {
    const { words, options } = wordsIn(["const V = { fog: 1, drops: 2 }; [{ value: 'team' }, { value: 3 }]"]);
    assert.ok(['fog', 'drops', 'team'].every((word) => words.includes(word)));
    assert.deepEqual(options, ['team', 3]);
});

test('設定は、validate が受け付けた値に1つずつ替える', () => {
    const settings = {
        defaults: () => ({ a: false, size: 9, mode: 'x' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            return { a: next.a, size: [9, 13].includes(next.size) ? next.size : 9, mode: ['x', 'y'].includes(next.mode) ? next.mode : 'x' };
        }
    };
    assert.deepEqual(settingVariants(settings, { words: ['y', 'z'] }),
        [{ key: 'a', value: true }, { key: 'size', value: 13 }, { key: 'mode', value: 'y' }]);
});

test('何でも受け付ける設定は、選択肢の値だけにする', () => {
    const settings = { defaults: () => ({ mode: 'x' }), validate: (patch, current) => ({ ...current, ...patch }) };
    assert.deepEqual(settingVariants(settings, { words: ['junk'], options: ['y'] }), [{ key: 'mode', value: 'y' }]);
});

test('組み合わせ：最少と最多、人1人と人2人。2人いないと始められないゲームは途中で抜ける', () => {
    const cases = roomCases({ minPlayers: 3, maxPlayers: 4, allowCpu: true, onPlayerGone: () => {} }, [{ key: 'a', value: true }]);
    assert.deepEqual(cases.map((c) => [c.count, c.humans, c.join]), [[3, 1, 2], [3, 2, 2], [4, 1, 2], [4, 2, 2], [3, 1, 2]]);
    assert.deepEqual(roomCases({ minPlayers: 2, maxPlayers: 2, allowCpu: true }).map((c) => c.humans), [2]);
    assert.deepEqual(roomCases({ minPlayers: 1, maxPlayers: 4 }).map((c) => [c.count, c.humans]), [[1, 1], [4, 4]]);
});

test('ビューの違いは項目の名前で返す。縮めた events は新しい側だけを比べる', () => {
    assert.deepEqual(viewDiff({ n: 1, events: [{ i: 2 }] }, { n: 1, events: [{ i: 1 }, { i: 2 }] }), []);
    assert.deepEqual(viewDiff({ n: 1 }, { n: 2 }), ['n']);
    assert.deepEqual(viewDiff({ n: 1, events: [{ i: 1 }] }, { n: 1, events: [] }, ['events']), []);
});

test('手引き用に包んだ操作は、中身を取り出す', () => {
    assert.deepEqual(commandOf({ command: { type: 'roll' }, goal: null }), { type: 'roll' });
    assert.deepEqual(commandOf({ type: 'move', command: 'x' }), { type: 'move', command: 'x' });
    assert.equal(commandOf(undefined), null);
});

test('表は、ゲームごとに数える', () => {
    assert.match(summaryTable([{ game: 'a', status: 'ok' }, { game: 'a', status: 'fail', rejected: 2 }]), /\| a \| 1 \| 0 \| 0 \| 1 \| 2 \| 0 \|/);
});
