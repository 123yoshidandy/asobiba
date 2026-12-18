// ゲームの追加日（games/<名前>/package.json を最初にコミットした日。--follow は使わない）を、git の履歴から求めて scripts/portal/added.json に書く
// 使い方: node scripts/portal/update-added.mjs          データにないゲームだけ足す（新しいゲームを足したとき）
//         node scripts/portal/update-added.mjs --all    すべて求め直す
// 浅い clone では最初のコミットまでたどれないので、そのときは何も書かずに終わる（git fetch --unshallow してから流す）
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { listGames } from '../lib/games.mjs';
import { ADDED_FILE, DATE_PATTERN, loadAdded } from './added.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

// package.json を足した最初のコミットの日。履歴になければ null
// --follow は付けない（新しい package.json を、似たほかのゲームの package.json の写しとみなして、そちらの履歴までさかのぼり、古い日付になる）
export const firstCommitDate = (game, { cwd = root } = {}) => {
    const out = execFileSync('git', ['log', '--diff-filter=A', '--format=%as', '--', `games/${game}/package.json`], { cwd, encoding: 'utf8' }).trim();
    const lines = out.split('\n').filter(Boolean);
    const date = lines[lines.length - 1];
    return date && DATE_PATTERN.test(date) ? date : null;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    if (git('rev-parse', '--is-shallow-repository') === 'true') {
        console.error('浅い clone なので、追加日を求められない（git fetch --unshallow をしてから流す）');
        process.exit(1);
    }
    const all = process.argv.includes('--all');
    const current = loadAdded();
    const games = listGames(join(root, 'games'));
    const next = {};
    const skipped = [];
    for (const game of games) {
        const date = !all && current[game] ? current[game] : firstCommitDate(game);
        if (date) next[game] = date;
        else skipped.push(game);
    }
    const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    writeFileSync(ADDED_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
    const added = Object.keys(sorted).filter((game) => current[game] !== sorted[game]);
    console.log(`${Object.keys(sorted).length} 本の追加日を書いた（更新・追加 ${added.length} 本）`);
    if (skipped.length > 0) console.warn(`履歴にまだなく（未コミット）、追加日がないゲーム: ${skipped.join(', ')}`);
}
