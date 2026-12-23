// 接続先を書くスクリプト（scripts/set-online-url.mjs）のテスト
// 書き換えるテストは、一時フォルダに写したファイルで行う（リポジトリのファイルは書き換えない）
// 使い方: node --test scripts/set-online-url.test.mjs
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setOnlineUrl, setStatsUrl, normalizeUrl, normalizeStatsUrl, URL_FILE } from './set-online-url.mjs';
import { hasDeployedServer } from './portal/metadata.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const URL = 'wss://abc123.execute-api.ap-northeast-1.amazonaws.com/prod';

let root;
const read = () => readFileSync(join(root, URL_FILE), 'utf8');

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'set-online-url-'));
    cpSync(join(repoRoot, URL_FILE), join(root, URL_FILE));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test('接続先を online-url.js の1か所に書く（?game= は付けない）。コメントは残る', () => {
    const report = setOnlineUrl({ root, url: `${URL}/` });
    assert.equal(report.changed, true);
    assert.match(read(), new RegExp(`^globalThis\\.DEPLOYED_SERVER_URL = '${URL}';$`, 'm'));
    assert.match(read(), /オンライン対戦の接続先/);
    assert.equal(hasDeployedServer(join(root, URL_FILE)), true);
});

test('もう一度同じ値を書いても変わらない。--dry-run は書かない', () => {
    setOnlineUrl({ root, url: URL });
    assert.equal(setOnlineUrl({ root, url: URL }).changed, false);
    const before = read();
    assert.equal(setOnlineUrl({ root, url: '', dryRun: true }).changed, true);
    assert.equal(read(), before);
});

test('空にすると配備先なし（公開したページで「オンラインで遊ぶ」を出さない）に戻る', () => {
    setOnlineUrl({ root, url: URL });
    setOnlineUrl({ root, url: '' });
    assert.match(read(), /^globalThis\.DEPLOYED_SERVER_URL = '';$/m);
    assert.equal(hasDeployedServer(join(root, URL_FILE)), false);
});

test('記録の API の URL は DEPLOYED_STATS_URL に書き、接続先の行は変えない', () => {
    const before = read();
    const report = setStatsUrl({ root, url: 'https://new123.execute-api.ap-northeast-1.amazonaws.com/' });
    assert.equal(report.changed, true);
    assert.match(read(), /^globalThis\.DEPLOYED_STATS_URL = 'https:\/\/new123\.execute-api\.ap-northeast-1\.amazonaws\.com';$/m);
    assert.equal(read().match(/^globalThis\.DEPLOYED_SERVER_URL.*$/m)[0], before.match(/^globalThis\.DEPLOYED_SERVER_URL.*$/m)[0]);
    for (const bad of ['http://example.com', URL, 'https://exa mple.com', "https://a.example/'"]) {
        assert.throws(() => normalizeStatsUrl(bad), /URL の形が違います/, bad);
    }
});

test('接続先の形が違えば断る（ws://・?game= 付き・空白入り）', () => {
    for (const bad of ['ws://example.com/prod', `${URL}?game=azul`, 'https://example.com', 'wss://exa mple.com']) {
        assert.throws(() => normalizeUrl(bad), /接続先の形が違います/, bad);
        assert.throws(() => setOnlineUrl({ root, url: bad }), /接続先の形が違います/, bad);
    }
    assert.equal(normalizeUrl(` ${URL}// `), URL);
});

test('リポジトリの online-url.js は、読める形の URL を1つ持つ。各ゲームの online-config.js は URL を持たない（GAME だけ）', () => {
    const text = readFileSync(join(repoRoot, URL_FILE), 'utf8');
    assert.equal([...text.matchAll(/^globalThis\.DEPLOYED_SERVER_URL = '([^']*)';$/gm)].length, 1);
    const games = readdirSync(join(repoRoot, 'games'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    let checked = 0;
    for (const game of games) {
        let config;
        try {
            config = readFileSync(join(repoRoot, 'games', game, 'public', 'js', 'online-config.js'), 'utf8');
        } catch {
            continue;
        }
        checked++;
        assert.doesNotMatch(config, /wss?:\/\/[a-z0-9][a-z0-9-]*\.[a-z]/, `${game}: online-config.js に接続先を書かない`);
        assert.match(config, new RegExp(`GAME = '${game}'`), game);
    }
    assert.ok(checked > 100);
});
