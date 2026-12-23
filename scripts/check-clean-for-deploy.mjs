// 手元のデプロイ（npm run deploy:server）の前に、サーバーに載るファイルが未コミット・未追跡でないかと、HEAD が origin/main と同じかを確かめる
// 作業フォルダの games/*/server/src/game-definition.js は、未追跡のものも束ねに入るので、
// 書きかけのゲームや git のどのコミットにもない変更が、本番に載るのを防ぐ（docs/server-merge.md）
// HEAD が origin/main と違うと、古いコミットで本番が黙って前の版に戻ったり、push していないコミットが載ったりするので止める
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

// HEAD と origin/main のコミットが同じかを { ok, message } で返す。originMain が空（取得できない）ときも止める
export function checkHead(head, originMain, { allowDirty = false } = {}) {
    if (originMain && head === originMain) return { ok: true, message: '' };
    const reason = originMain
        ? `HEAD（${head.slice(0, 8)}）が origin/main（${originMain.slice(0, 8)}）と違います（push していないか、古いコミットです）`
        : 'origin/main を取得できないので、HEAD と同じかを確かめられません';
    if (allowDirty) return { ok: true, message: `警告: ${reason}。このままデプロイします` };
    return { ok: false, message: `${reason}。デプロイを止めました\n非常時にあえて載せるときは ALLOW_DIRTY=1 npm run deploy:server` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const allowDirty = process.argv.includes('--allow-dirty') || process.env.ALLOW_DIRTY === '1';
    const porcelain = execFileSync('git', ['status', '--porcelain', '--', ...DEPLOY_PATHS], { cwd: root, encoding: 'utf8' });
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
    let originMain = '';
    try {
        git('fetch', '--quiet', 'origin', 'main');
        originMain = git('rev-parse', 'FETCH_HEAD');
    } catch { /* つながらないときは、checkHead で止める */ }
    const results = [checkClean(porcelain, { allowDirty }), checkHead(git('rev-parse', 'HEAD'), originMain, { allowDirty })];
    for (const { ok, message } of results) if (message) (ok ? console.warn : console.error)(message);
    process.exit(results.every((result) => result.ok) ? 0 : 1);
}
