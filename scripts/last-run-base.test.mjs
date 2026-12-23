import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listArgs } from './last-run-base.mjs';

test('成功した実行の先頭1件を調べる。イベントは指定したときだけ絞る', () => {
    const args = listArgs({ repository: 'o/r', workflow: 'test.yml', branch: 'main', event: 'push' }).join(' ');
    assert.match(args, /-R o\/r --workflow test\.yml --branch main --event push --status success --limit 1/);
    assert.doesNotMatch(listArgs({ workflow: 'deploy-server.yml', branch: 'main' }).join(' '), /--event|-R/);
});
