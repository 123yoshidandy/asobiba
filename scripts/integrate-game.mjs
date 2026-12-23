// 新しいゲームを、共有のファイルに取り込む（コミットの前に、直下で流す）
// 使い方: node scripts/integrate-game.mjs <ゲーム> [<ゲーム>…]
//   <ゲーム> は games/ の下のフォルダ名。何も渡さないと、この説明を出して終わる（何も変えない）
// やること:
//   1. package.json の name が、フォルダ名と違うゲームを揃える（手本のコピーで名前が残ると、npm の workspace が止まる）
//   2. 渡したゲームの online-config.js が、今の形（GAME だけ。接続先は直下の online-url.js の1か所）か確かめる。古い形なら知らせる
//   3. package-lock.json を作り直し、git にまだ1つもファイルがないゲーム（作りかけ）のうち、今回渡していないものの分は外す
// 詳しい手順は docs/architecture.md の「新しいゲームを足す手順」
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const games = process.argv.slice(2);
if (games.length === 0 || games.includes('--help') || games.includes('-h')) {
    console.log('使い方: node scripts/integrate-game.mjs <ゲーム> [<ゲーム>…]');
    console.log('  package.json の name の統一・online-config.js の形の確認・package-lock.json の作り直しをする');
    process.exit(games.length === 0 ? 1 : 0);
}
const sh = (cmd) => execSync(cmd, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

// 1. package.json の name を、フォルダ名に揃える
for (const g of readdirSync(join(root, 'games'))) {
    const f = join(root, 'games', g, 'package.json');
    if (!existsSync(f)) continue;
    const s = readFileSync(f, 'utf8');
    const m = s.match(/"name":\s*"([^"]*)"/);
    if (m && m[1] !== g) {
        writeFileSync(f, s.replace(m[0], `"name": "${g}"`));
        console.log(`名前を直した: ${g}（${m[1]}）`);
    }
}

// 2. online-config.js は GAME だけの形。接続先の URL は直下の online-url.js に1か所（各ゲームには書かない）
for (const game of games) {
    const file = join(root, 'games', game, 'public/js/online-config.js');
    if (!existsSync(file)) { console.log(`${game}: online-config.js なし（オンラインなし）`); continue; }
    if (readFileSync(file, 'utf8').includes('DEPLOYED_SERVER_URL')) {
        console.log(`${game}: 古い形（URL が書いてある）。games/hex/public/js/online-config.js の形に直す`);
    }
}

// 3. package-lock.json を作り直し、作りかけ（git に1つもファイルがない）のうち、今回渡していないものを外す
sh('npm install --package-lock-only --ignore-scripts');
const lockFile = join(root, 'package-lock.json');
const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
const untracked = [];
for (const key of Object.keys(lock.packages)) {
    const name = key.match(/^games\/([^/]+)$/)?.[1];
    if (!name || games.includes(name)) continue;
    if (sh(`git ls-files games/${name}`).trim() === '') {
        delete lock.packages[key];
        delete lock.packages[`node_modules/${name}`];
        untracked.push(name);
    }
}
writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n');
console.log(`lock から外した作りかけ: ${untracked.join(' ') || 'なし'}`);
console.log(sh('git diff --stat package-lock.json').trim());
