// 一覧ページの JS が import するファイルが、_site/portal/ に写されることの確かめ（足し忘れると、歯車・ログインなどの JS が読めずボタンが効かない。#123）
// 使い方: node --test scripts/portal/site-imports.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const portalDir = join(root, 'scripts', 'portal');
const kitClient = join(root, 'packages', 'netplay-kit', 'client');
const buildSource = readFileSync(join(root, 'scripts', 'build-site.mjs'), 'utf8');

const importsOf = (file) => [...readFileSync(file, 'utf8').matchAll(/^\s*import\s+(?:[^'"]*?from\s+)?['"](\.[^'"]+)['"]/gm)].map((m) => m[1]);

test('一覧ページの JS が（たどった先も含めて）import する相対のファイルは、写し先に置かれる', () => {
    const queue = readdirSync(portalDir).filter((name) => name.endsWith('.js') && name !== 'links.js').map((name) => join(portalDir, name));
    const seen = new Set();
    while (queue.length > 0) {
        const file = queue.shift();
        if (seen.has(file)) continue;
        seen.add(file);
        for (const spec of importsOf(file)) {
            const name = basename(spec);
            const local = join(portalDir, name);
            const kit = join(kitClient, name);
            if (existsSync(local)) { queue.push(local); continue; }   // scripts/portal/ の JS は全部写される
            assert.ok(existsSync(kit), `${basename(file)} の import ${spec} の置き場がない`);
            assert.ok(buildSource.includes(`'${name}'`), `${spec} を build-site.mjs が _site/portal/ に写していない`);
            queue.push(kit);
        }
    }
});
