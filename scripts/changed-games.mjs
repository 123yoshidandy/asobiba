// 変わったファイルから、テストを流すゲームと共通の部品を選ぶ
// - games/<名前>/ が変わった → そのゲーム
// - packages/<部品>/ が変わった → その部品と、それを package.json の依存に書いているか、テスト（test/・tests/）で import しているゲーム・部品
//   （import は、部品の名前でも、相対パス（../../../packages/<部品>/…）でもよい。選ばれた部品を使うものも、増えなくなるまでたどる）
//   （test-kit は、依存に書かずに import しているゲームが多いので、import も見る）
//   （clock・controller-kit・cpu-level・line-kit・motion・pwa・random・review-kit・shell-kit・solo-race-kit・storage・ui-parts は、写しを持つゲーム（<部品>.lock.json がある）も流す。写しを通してゲームのテストが本体を使うため）
// - ゲームの BGM の曲（sound/bgm.js）が変わった → そのゲームと、曲を検査する packages/sound
// - 直下の package.json・vitest.base.js が変わった → 全部
// - server/ が変わった → テストが ../../../server/ を import しているゲーム
// - package-lock.json が変わった → ワークスペース（games/・packages/）以外の依存が変わったときだけ全部
//   （新しいゲームの登録だけの変更では、ほかのゲームのテストは要らない）
// - 直下の scripts/ が変わった → なし（ゲームのテストは scripts/ に依存しない。scripts/ のテストは別の手順で流す）
// - それ以外（README・docs など）だけなら → なし
// 使い方: node scripts/changed-games.mjs <比べる元のコミット>
//   出力（1行ずつ）: games/<名前> か packages/<部品>（npm test -w にそのまま渡せる形）
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname, relative, resolve, sep } from 'node:path';
import { listGames } from './lib/games.mjs';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// 写しを持つゲームも流す部品（<部品>.lock.json で見分ける）
// sound は、ほぼすべてのゲームが写しを持ち、写しの確認（sync.mjs check --all）で足りるので入れない
const COPIED_PACKAGES = ['clock', 'controller-kit', 'cpu-level', 'line-kit', 'motion', 'pwa', 'random', 'review-kit', 'shell-kit', 'solo-race-kit', 'storage', 'ui-parts'];

// 変わったら全部流す、直下のファイル（package.json は依存の変更、vitest.base.js は全ゲームの vitest 設定の共通部分）
const ROOT_ALL = ['package.json', 'vitest.base.js'];

const workspaces = (dir) => listGames(join(root, dir)) // package.json のあるフォルダ（packages/ も同じ条件）
    .map((name) => ({
        path: `${dir}/${name}`,
        pkg: JSON.parse(readFileSync(join(root, dir, name, 'package.json'), 'utf8')),
        ...testImports(join(root, dir, name)),
        copies: COPIED_PACKAGES.filter((pkg) => existsSync(join(root, dir, name, `${pkg}.lock.json`)))
    }));

// test/・tests/ の JS が import しているもの
// - imports：部品の名前（'test-kit/pwa.js' なら test-kit。'../../../packages/test-kit/pwa.js' の相対パスでも同じ）
// - usesServer：直下の server/ を相対パスで import しているか（pokemon-ierukana の図鑑など）
function testImports(workspaceDir) {
    const imports = new Set();
    let usesServer = false;
    for (const testDir of ['test', 'tests'].map((sub) => join(workspaceDir, sub)).filter(existsSync)) {
        for (const file of readdirSync(testDir, { recursive: true })) {
            if (!/\.m?js$/.test(file)) continue;
            const text = readFileSync(join(testDir, file), 'utf8');
            for (const [, spec] of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g)) {
                if (!spec.startsWith('.')) {
                    if (/^[a-z]/.test(spec) && !spec.includes(':')) imports.add(spec.split('/')[0]);
                    continue;
                }
                const [top, name] = relative(root, resolve(testDir, dirname(file), spec)).split(sep);
                if (top === 'packages') imports.add(name);
                if (top === 'server') usesServer = true;
            }
        }
    }
    return { imports: [...imports], usesServer };
}

// package-lock.json の、ワークスペース（games/・packages/ とそのリンク）以外の中身が変わったか
// 読めないとき（元のコミットにない、壊れているなど）は、安全側に true
export function lockDepsChanged(baseText, headText) {
    try {
        const outside = (text) => {
            const { packages = {} } = JSON.parse(text);
            const kept = {};
            for (const [key, value] of Object.entries(packages)) {
                if (key === '') kept[key] = { dependencies: value.dependencies, devDependencies: value.devDependencies };
                else if (!key.startsWith('games/') && !key.startsWith('packages/') && !value.link) kept[key] = value;
            }
            return JSON.stringify(kept);
        };
        return outside(baseText) !== outside(headText);
    } catch {
        return true;
    }
}

export function selectWorkspaces(changedFiles, { games = workspaces('games'), packages = workspaces('packages'), lockChanged = true } = {}) {
    const all = [...packages, ...games];
    const everything = ROOT_ALL.some((file) => changedFiles.includes(file)) || (changedFiles.includes('package-lock.json') && lockChanged);
    if (everything) return all.filter(({ pkg }) => pkg.scripts?.test).map(({ path }) => path);

    const selected = new Set();
    for (const file of changedFiles) {
        const [top, name] = file.split('/');
        if ((top === 'games' || top === 'packages') && name) selected.add(`${top}/${name}`);
        if (top === 'games' && /\/js\/sound\/bgm\.js$/.test(file)) selected.add('packages/sound');
    }
    // 直下の server/ が変わったら、そのコードをテストで import しているゲームも流す
    if (changedFiles.some((file) => file.startsWith('server/'))) {
        for (const game of games) if (game.usesServer) selected.add(game.path);
    }
    // 変わった共通の部品を使うゲーム・部品（puzzle-kit が netplay-kit を使うなど）も流す
    // 部品が部品を使う（netplay-kit が random を使うなど）ので、増えなくなるまで繰り返す
    let size;
    do {
        size = selected.size;
        for (const { path, pkg } of packages) {
            if (!selected.has(path)) continue;
            for (const user of [...games, ...packages]) {
                const deps = { ...user.pkg.dependencies, ...user.pkg.devDependencies };
                if (pkg.name in deps || user.imports?.includes(pkg.name) || user.copies?.includes(pkg.name)) selected.add(user.path);
            }
        }
    } while (selected.size > size);
    return all.filter(({ path, pkg }) => selected.has(path) && pkg.scripts?.test).map(({ path }) => path);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const base = process.argv[2];
    if (!base) {
        console.error('比べる元のコミットを指定してください');
        process.exit(2);
    }
    const changed = execFileSync('git', ['diff', '--name-only', base, 'HEAD'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
    let lockChanged = true;
    if (changed.includes('package-lock.json')) {
        try {
            const baseText = execFileSync('git', ['show', `${base}:package-lock.json`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
            lockChanged = lockDepsChanged(baseText, readFileSync(join(root, 'package-lock.json'), 'utf8'));
        } catch {
            lockChanged = true;
        }
    }
    console.log(selectWorkspaces(changed, { lockChanged }).join('\n'));
}
