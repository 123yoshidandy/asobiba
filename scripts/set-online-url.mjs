// まとめたサーバー（web-games-online）の接続先を、リポジトリ直下の online-url.js の1か所に書く（docs/server-merge.md の「切り替えの順番」の7）
// 各ゲームの online-config.js は GAME だけで、配備先は js/netplay/netplay-lobby.js が、サイトの直下の online-url.js（build-site が写す）から読む。
// ?game=<名前> は resolveOnlineServerUrl が付けるので、ここでは付けない
// 記録の HTTP API の URL（DEPLOYED_STATS_URL）も、同じファイルに --stats で書く（js/netplay/user-stats.js が読む）
// 使い方: node scripts/set-online-url.mjs <wss://...> [--stats <https://...>] [--dry-run]
//         node scripts/set-online-url.mjs --stats <https://...> [--dry-run]
//   --dry-run … 書き換えずに、何が変わるかだけを出す
//   空文字（''）を渡すと、配備先なし（公開したページで「オンラインで遊ぶ」を出さない。--stats なら記録を送らない）に戻す
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
export const URL_FILE = 'online-url.js';

// API Gateway の WebSocketUrl の形（wss://<API>.execute-api.<region>.amazonaws.com/prod）。? や # は付けない
const URL_PATTERN = /^wss:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~-]+)*$/;

export const normalizeUrl = (url) => {
    const trimmed = String(url ?? '').trim().replace(/\/+$/, '');
    if (trimmed === '') return '';
    if (!URL_PATTERN.test(trimmed)) {
        throw new Error(`接続先の形が違います（wss://<API>.execute-api.ap-northeast-1.amazonaws.com/prod の形。?game= は付けない）: ${url}`);
    }
    return trimmed;
};

// HTTP API の StatsApiUrl の形（https://<API>.execute-api.<region>.amazonaws.com）
const STATS_URL_PATTERN = /^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~-]+)*$/;

export const normalizeStatsUrl = (url) => {
    const trimmed = String(url ?? '').trim().replace(/\/+$/, '');
    if (trimmed === '') return '';
    if (!STATS_URL_PATTERN.test(trimmed)) {
        throw new Error(`記録の API の URL の形が違います（https://<API>.execute-api.ap-northeast-1.amazonaws.com の形）: ${url}`);
    }
    return trimmed;
};

function writeConstant({ root, name, value, dryRun }) {
    const pattern = new RegExp(`^(globalThis\\.${name} = )'([^'\\n]*)'`, 'gm');
    const file = join(root, URL_FILE);
    const text = readFileSync(file, 'utf8');
    const matches = [...text.matchAll(pattern)];
    if (matches.length !== 1) throw new Error(`${URL_FILE} に globalThis.${name} = '...' がちょうど1つありません`);
    const from = matches[0][2];
    if (from !== value && !dryRun) writeFileSync(file, text.replace(pattern, (_, head) => `${head}'${value}'`));
    return { file: URL_FILE, from, url: value, changed: from !== value };
}

export const setOnlineUrl = ({ root = repoRoot, url, dryRun = false }) => writeConstant({ root, name: 'DEPLOYED_SERVER_URL', value: normalizeUrl(url), dryRun });
export const setStatsUrl = ({ root = repoRoot, url, dryRun = false }) => writeConstant({ root, name: 'DEPLOYED_STATS_URL', value: normalizeStatsUrl(url), dryRun });

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const args = process.argv.slice(2);
    const dryRun = args.includes('--dry-run');
    const statsAt = args.indexOf('--stats');
    const statsUrl = statsAt >= 0 ? args[statsAt + 1] : undefined;
    const [url] = args.filter((arg, index) => !arg.startsWith('--') && (statsAt < 0 || index !== statsAt + 1));
    if ((url === undefined && statsUrl === undefined) || (statsAt >= 0 && (statsUrl === undefined || statsUrl.startsWith('--')))) {
        console.error('使い方: node scripts/set-online-url.mjs [<wss://...>] [--stats <https://...>] [--dry-run]');
        process.exit(2);
    }
    try {
        // 両方渡されたときは、片方だけ書き換わらないように、先に形を確かめる
        if (url !== undefined) normalizeUrl(url);
        if (statsUrl !== undefined) normalizeStatsUrl(statsUrl);
        const reports = [];
        if (url !== undefined) reports.push(setOnlineUrl({ url, dryRun }));
        if (statsUrl !== undefined) reports.push(setStatsUrl({ url: statsUrl, dryRun }));
        for (const { file, from, url: value, changed } of reports) {
            console.log(changed ? `${dryRun ? '書き換える予定（--dry-run なので書いていない）' : '書き換えた'}: ${file}: '${from}' → '${value}'` : `同じ値なので変えなかった: ${file}: '${from}'`);
        }
    } catch (error) {
        console.error(error.message);
        process.exit(2);
    }
}
