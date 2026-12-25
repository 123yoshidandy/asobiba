// テストを流すゲームの選び方（scripts/changed-games.mjs）のテスト
// 使い方: node --test scripts/changed-games.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { selectWorkspaces, lockDepsChanged } from './changed-games.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const withTest = { test: 'vitest run' };
const packages = [
    { path: 'packages/test-kit', pkg: { name: 'test-kit' }, imports: [] },
    { path: 'packages/netplay-kit', pkg: { name: 'netplay-kit', scripts: withTest }, imports: [] },
    { path: 'packages/sound', pkg: { name: 'sound', scripts: withTest }, imports: [] }
];
const games = [
    { path: 'games/a', pkg: { scripts: withTest, devDependencies: { 'test-kit': '*' } }, imports: ['test-kit'] },
    { path: 'games/b', pkg: { scripts: withTest }, imports: ['test-kit'] },
    { path: 'games/c', pkg: { scripts: withTest, dependencies: { 'netplay-kit': '*' } }, imports: [] }
];
const select = (files) => selectWorkspaces(files, { games, packages });

test('ゲームが変わったら、そのゲームだけ', () => {
    assert.deepEqual(select(['games/b/public/js/game.js']), ['games/b']);
});

test('部品が変わったら、依存に書いたゲームと、テストで import しているゲームも流す', () => {
    assert.deepEqual(select(['packages/test-kit/pwa.js']), ['games/a', 'games/b']);
    assert.deepEqual(select(['packages/netplay-kit/server/room.js']), ['packages/netplay-kit', 'games/c']);
});

test('写しを配る部品が変わったら、写しを持つゲームも流す', () => {
    const clock = { path: 'packages/clock', pkg: { name: 'clock', scripts: withTest }, imports: [] };
    const withCopy = [...games, { path: 'games/d', pkg: { scripts: withTest }, imports: [], copies: ['clock'] }];
    assert.deepEqual(selectWorkspaces(['packages/clock/src/clock.js'], { games: withCopy, packages: [...packages, clock] }), ['packages/clock', 'games/d']);
});

test('曲が変わったら、packages/sound も流す', () => {
    assert.deepEqual(select(['games/c/public/js/sound/bgm.js']), ['packages/sound', 'games/c']);
});

test('直下の package.json が変わったら全部、scripts/ や docs だけならなし', () => {
    assert.deepEqual(select(['package.json']), ['packages/netplay-kit', 'packages/sound', 'games/a', 'games/b', 'games/c']);
    assert.deepEqual(select(['scripts/check-games.mjs']), []);
    assert.deepEqual(select(['README.md', 'docs/standards.md']), []);
});

test('vitest.base.js が変わったら全部', () => {
    assert.deepEqual(select(['vitest.base.js']), ['packages/netplay-kit', 'packages/sound', 'games/a', 'games/b', 'games/c']);
});

test('直下の server/ が変わったら、それを import しているゲームだけ流す', () => {
    const withServer = [...games, { path: 'games/d', pkg: { scripts: withTest }, imports: [], usesServer: true }];
    assert.deepEqual(selectWorkspaces(['server/src/dex.js'], { games: withServer, packages }), ['games/d']);
    assert.deepEqual(select(['server/src/dex.js']), []);
});

test('部品が別の部品の依存に書かれていれば、その部品のテストも流す', () => {
    const puzzleKit = { path: 'packages/puzzle-kit', pkg: { name: 'puzzle-kit', scripts: withTest, dependencies: { 'netplay-kit': '*' } }, imports: [] };
    assert.deepEqual(selectWorkspaces(['packages/netplay-kit/server/room.js'], { games, packages: [...packages, puzzleKit] }), ['packages/netplay-kit', 'packages/puzzle-kit', 'games/c']);
});

test('package-lock.json は、ワークスペース以外の依存が変わったときだけ全部', () => {
    const all = ['packages/netplay-kit', 'packages/sound', 'games/a', 'games/b', 'games/c'];
    assert.deepEqual(selectWorkspaces(['package-lock.json'], { games, packages, lockChanged: true }), all);
    assert.deepEqual(selectWorkspaces(['package-lock.json', 'games/c/package.json'], { games, packages, lockChanged: false }), ['games/c']);
    assert.deepEqual(selectWorkspaces(['package-lock.json'], { games, packages, lockChanged: false }), []);
});

test('lockDepsChanged：ワークスペースの追加だけなら false、外の依存が変わったら true、読めなければ true', () => {
    const lock = (packages) => JSON.stringify({ packages });
    const base = lock({ '': { dependencies: { x: '1' }, workspaces: ['games/*'] }, 'node_modules/x': { version: '1.0.0' }, 'games/a': { dependencies: { 'netplay-kit': '*' } }, 'node_modules/a': { link: true, resolved: 'games/a' } });
    const added = lock({ '': { dependencies: { x: '1' }, workspaces: ['games/*'] }, 'node_modules/x': { version: '1.0.0' }, 'games/a': { dependencies: { 'netplay-kit': '*' } }, 'node_modules/a': { link: true, resolved: 'games/a' }, 'games/b': { dependencies: { 'netplay-kit': '*' } }, 'node_modules/b': { link: true, resolved: 'games/b' } });
    const bumped = lock({ '': { dependencies: { x: '1' }, workspaces: ['games/*'] }, 'node_modules/x': { version: '1.0.1' }, 'games/a': { dependencies: { 'netplay-kit': '*' } }, 'node_modules/a': { link: true, resolved: 'games/a' } });
    const rootDep = lock({ '': { dependencies: { x: '1', y: '2' }, workspaces: ['games/*'] }, 'node_modules/x': { version: '1.0.0' }, 'games/a': { dependencies: { 'netplay-kit': '*' } }, 'node_modules/a': { link: true, resolved: 'games/a' } });
    assert.equal(lockDepsChanged(base, added), false);
    assert.equal(lockDepsChanged(base, bumped), true);
    assert.equal(lockDepsChanged(base, rootDep), true);
    assert.equal(lockDepsChanged('壊れている', added), true);
});

test('このリポジトリで test-kit を変えたら、全ゲームと test-kit 自身のテストを流す', () => {
    const all = readdirSync(join(root, 'games')).filter((name) => existsSync(join(root, 'games', name, 'package.json')));
    const selected = selectWorkspaces(['packages/test-kit/pwa.js']);
    assert.equal(selected.filter((path) => path.startsWith('games/')).length, all.length);
    assert.ok(selected.includes('packages/test-kit'));
});

test('このリポジトリで packages/clock を変えたら、時計の写しを持つゲームも流す', () => {
    const selected = selectWorkspaces(['packages/clock/src/clock.js']);
    assert.equal(selected[0], 'packages/clock');
    for (const game of ['chess', 'go', 'gomoku', 'shogi', 'xiangqi']) assert.ok(selected.includes(`games/${game}`), game);
    assert.ok(!selected.includes('games/sudoku'));
});

test('このリポジトリで packages/cpu-level を変えたら、CPU の強さの写しを持つゲームも流す', () => {
    const withCopy = readdirSync(join(root, 'games')).filter((name) => existsSync(join(root, 'games', name, 'cpu-level.lock.json')));
    assert.ok(withCopy.length > 0);
    const selected = selectWorkspaces(['packages/cpu-level/src/cpu-levels.js']);
    for (const name of withCopy) assert.ok(selected.includes(`games/${name}`), name);
    assert.ok(selected.includes('packages/cpu-level'));
});

test('このリポジトリで packages/storage を変えたら、保存の部品の写しを持つゲームも流す', () => {
    const withCopy = readdirSync(join(root, 'games')).filter((name) => existsSync(join(root, 'games', name, 'storage.lock.json')));
    assert.ok(withCopy.length > 0);
    const selected = selectWorkspaces(['packages/storage/src/safe-storage.js']);
    for (const name of withCopy) assert.ok(selected.includes(`games/${name}`), name);
    assert.ok(selected.includes('packages/storage'));
});

test('このリポジトリで packages/ui-parts・packages/controller-kit を変えたら、写しを持つゲームも流す', () => {
    for (const [pkg, file] of [['ui-parts', 'src/more-settings.js'], ['controller-kit', 'src/duel-game-controller.js']]) {
        const withCopy = readdirSync(join(root, 'games')).filter((name) => existsSync(join(root, 'games', name, `${pkg}.lock.json`)));
        assert.ok(withCopy.length > 0);
        const selected = selectWorkspaces([`packages/${pkg}/${file}`]);
        assert.deepEqual(withCopy.map((name) => `games/${name}`).filter((path) => !selected.includes(path)), []);
    }
});

test('このリポジトリで packages/random を変えたら、乱数の写しを持つゲームも流す', () => {
    // パズルは、乱数の写しを puzzle-kit から受け取る（random.lock.json を持たない）。ほかの部品をたどって多めに選ばれる分は、数えない
    const withCopy = readdirSync(join(root, 'games')).filter((name) => ['random.lock.json', 'puzzle-kit.lock.json'].some((file) => existsSync(join(root, 'games', name, file))));
    assert.ok(withCopy.length > 100);
    const selected = selectWorkspaces(['packages/random/src/random.js']);
    assert.deepEqual(withCopy.map((name) => `games/${name}`).filter((path) => !selected.includes(path)), []);
    assert.ok(selected.includes('packages/random'));
});

test('部品を使う部品を使うゲームまで、増えなくなるまでたどる', () => {
    // 後ろの部品（random）から前の部品（netplay-kit）へのつながりも拾う
    const chained = [
        { path: 'packages/netplay-kit', pkg: { name: 'netplay-kit', scripts: withTest, dependencies: { random: '*' } }, imports: [] },
        { path: 'packages/random', pkg: { name: 'random', scripts: withTest }, imports: [] }
    ];
    assert.deepEqual(selectWorkspaces(['packages/random/src/random.js'], { games, packages: chained }), ['packages/netplay-kit', 'packages/random', 'games/c']);
});

test('このリポジトリの全ゲーム・部品のテストが読む packages/ は、変えるとすべて選ばれる', () => {
    const files = (dir) => !existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory()
        ? (entry.name === 'node_modules' ? [] : files(join(dir, entry.name)))
        : /\.m?js$/.test(entry.name) ? [join(dir, entry.name)] : []);
    const imported = new Map(); // ファイル → 読んでいるファイル
    const importsOf = (file) => {
        if (!imported.has(file)) {
            const specs = readFileSync(file, 'utf8').matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g);
            imported.set(file, [...specs].map(([, spec]) => {
                if (spec.startsWith('.')) return resolve(dirname(file), spec);
                return existsSync(join(root, 'packages', spec.split('/')[0], 'package.json')) ? join(root, 'packages', spec) : null;
            }).filter((path) => path && existsSync(path) && statSync(path).isFile()));
        }
        return imported.get(file);
    };
    const selections = new Map(); // 部品 → 選ばれるもの
    const missed = [];
    for (const top of ['games', 'packages']) {
        for (const name of readdirSync(join(root, top))) {
            const workspace = `${top}/${name}`;
            const manifest = join(root, workspace, 'package.json');
            if (!existsSync(manifest) || !JSON.parse(readFileSync(manifest, 'utf8')).scripts?.test) continue;
            const seen = new Set();
            const stack = ['test', 'tests'].flatMap((sub) => files(join(root, workspace, sub)));
            while (stack.length > 0) {
                const file = stack.pop();
                if (seen.has(file)) continue;
                seen.add(file);
                stack.push(...importsOf(file));
                const [dir, pkg, ...rest] = relative(root, file).split(sep);
                if (dir !== 'packages' || `${dir}/${pkg}` === workspace) continue;
                if (!selections.has(pkg)) selections.set(pkg, new Set(selectWorkspaces([[dir, pkg, ...rest].join('/')])));
                if (!selections.get(pkg).has(workspace)) missed.push(`${pkg} → ${workspace}`);
            }
        }
    }
    assert.deepEqual([...new Set(missed)], []);
});
