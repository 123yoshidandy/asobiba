// 追加日（update-added.mjs の firstCommitDate）のテスト
// 使い方: node --test scripts/portal/update-added.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { firstCommitDate } from './update-added.mjs';
import { loadAdded } from './added.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const commit = (cwd, date, message) => {
    const env = { ...process.env, GIT_AUTHOR_DATE: `${date}T12:00:00+09:00`, GIT_COMMITTER_DATE: `${date}T12:00:00+09:00` };
    execFileSync('git', ['add', '-A'], { cwd });
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', message], { cwd, env });
};

test('よく似た package.json を後から足しても、その日の日付になる（--follow で古い日付に引かれない）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'added-'));
    try {
        execFileSync('git', ['init', '-q'], { cwd: dir });
        const pkg = JSON.stringify({ name: 'same', version: '1.0.0', scripts: { test: 'node --test' } }, null, 2);
        mkdirSync(join(dir, 'games', 'old'), { recursive: true });
        writeFileSync(join(dir, 'games', 'old', 'package.json'), pkg);
        commit(dir, '2026-11-25', 'old');
        mkdirSync(join(dir, 'games', 'fresh'), { recursive: true });
        writeFileSync(join(dir, 'games', 'fresh', 'package.json'), pkg);
        commit(dir, '2026-12-17', 'fresh');
        writeFileSync(join(dir, 'games', 'fresh', 'package.json'), pkg.replace('1.0.0', '1.0.1'));
        commit(dir, '2026-12-18', 'bump');
        assert.equal(firstCommitDate('old', { cwd: dir }), '2026-11-25');
        assert.equal(firstCommitDate('fresh', { cwd: dir }), '2026-12-17', '最初に足した日（直したあとの日ではない）');
        assert.equal(firstCommitDate('none', { cwd: dir }), null, '履歴にないゲームは null');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('実リポジトリ：2026-12-16・17 に足したゲームの追加日が、added.json でもその日になっている', (t) => {
    if (execFileSync('git', ['rev-parse', '--is-shallow-repository'], { cwd: root, encoding: 'utf8' }).trim() === 'true') return t.skip('浅い clone');
    const added = loadAdded();
    for (const game of ['skat', 'yaniv', 'suguru', 'lits']) {
        const date = firstCommitDate(game);
        if (date === null) continue; // 未コミットのゲームは対象外
        assert.equal(added[game], date, `${game} の追加日`);
        assert.ok(date >= '2026-12-16', `${game} は 12/16 以降に足したゲーム（${date}）`);
    }
});
