import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertRemovable, buildServer } from './build-server.mjs';

const temp = () => mkdtempSync(join(tmpdir(), 'build-server-'));

test('出力先が、ない・空・前の出力のときは消してよい', (t) => {
    const dir = temp();
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    assertRemovable(join(dir, 'new'));
    assertRemovable(dir);
    writeFileSync(join(dir, 'handler.mjs'), '');
    assertRemovable(dir);
});

test('ほかのファイルがあるフォルダは、消さずに止める', async (t) => {
    const dir = temp();
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, 'keep.txt'), 'x');
    await assert.rejects(() => buildServer({ outdir: dir }), /消さずに止めます/);
    assert.ok(existsSync(join(dir, 'keep.txt')));
});
