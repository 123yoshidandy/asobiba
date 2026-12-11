// 手元のデプロイ（npm run deploy:server）の前に、サーバーに載るファイルが未コミット・未追跡でないかを確かめる
// 作業フォルダの games/*/server/src/game-definition.js は、未追跡のものも束ねに入るので、
// 書きかけのゲームや git のどのコミットにもない変更が、本番に載るのを防ぐ（docs/server-merge.md）
// 使い方: node scripts/check-clean-for-deploy.mjs [--allow-dirty]   （ALLOW_DIRTY=1 でも外せる）
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// サーバーの束ねに入る範囲
export const DEPLOY_PATHS = ['server', 'packages/netplay-kit/server', 'games'];

// git status --porcelain の出力から、汚れている行を取り出す
export const dirtyLines = (porcelain) => porcelain.split('\n').filter((line) => line.trim());

// { ok, message } を返す。allowDirty のときは、汚れていても ok
export function checkClean(porcelain, { allowDirty = false } = {}) {
    const lines = dirtyLines(porcelain);
    if (lines.length === 0) return { ok: true, message: '' };
    const shown = lines.slice(0, 30).map((line) => `  ${line}`).join('\n');
    const more = lines.length > 30 ? `\n  …ほか ${lines.length - 30} 件` : '';
    if (allowDirty) return { ok: true, message: `警告: 未コミット・未追跡の変更が ${lines.length} 件あるまま、デプロイします\n${shown}${more}` };
    return {
        ok: false,
        message: `未コミット・未追跡の変更が ${lines.length} 件あるので、デプロイを止めました（本番が git のどのコミットとも一致しなくなります）\n${shown}${more}\n`
            + '通常のデプロイは CI（main への push）に任せてください。非常時にあえて載せるときは ALLOW_DIRTY=1 npm run deploy:server'
    };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const allowDirty = process.argv.includes('--allow-dirty') || process.env.ALLOW_DIRTY === '1';
    const porcelain = execFileSync('git', ['status', '--porcelain', '--', ...DEPLOY_PATHS], { cwd: root, encoding: 'utf8' });
    const { ok, message } = checkClean(porcelain, { allowDirty });
    if (message) (ok ? console.warn : console.error)(message);
    process.exit(ok ? 0 : 1);
}
