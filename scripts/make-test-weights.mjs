// Test の実行ログから、ゲームごとの所要時間を取り出し、scripts/test-weights.json を作り直す
// 使い方:
//   1. 全ゲームに近い実行の、test (n/m) ジョブのログを集める
//        gh run list --workflow Test --limit 10 --json databaseId,headSha,createdAt
//        gh api repos/<owner>/<repo>/actions/runs/<runId>/jobs --jq '.jobs[]|select(.name|startswith("test ("))|.id'
//        gh api repos/<owner>/<repo>/actions/jobs/<jobId>/logs > <dir>/<runId>-<jobId>.txt
//   2. node scripts/make-test-weights.mjs <ログのファイルかフォルダ>...        （標準出力に JSON と要約。書き換えない）
//      node scripts/make-test-weights.mjs --write <ログのファイルかフォルダ>...  （test-weights.json を書き換える）
// 所要時間は、`##[group]games/<名前>` から次の `##[endgroup]` までのタイムスタンプの差（その仕事の npm test 1回分）
// 複数の実行があれば、ゲームごとに中央値を使う。MIN_SECONDS 以上のものだけ表に入れ、それ未満は DEFAULT_WEIGHT（全体の中央値）に任せる
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const MIN_SECONDS = 3;

const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// 1つのログから { 'games/x': 秒数 } を取り出す
export function parseLog(text) {
    const result = {};
    let current = null;
    for (const line of text.split('\n')) {
        const m = line.match(/^(\d{4}-\d\d-\d\dT[\d:.]+)Z (.*)$/);
        if (!m) continue;
        const time = Date.parse(`${m[1].slice(0, 23)}Z`);
        const body = m[2].replace(/\r$/, '');
        const group = body.match(/^##\[group\]((?:games|packages)\/[^\s]+)$/);
        if (group) current = { name: group[1], start: time };
        else if (body.startsWith('##[endgroup]') && current) {
            result[current.name] = (time - current.start) / 1000;
            current = null;
        }
    }
    return result;
}

// ゲームごとに、実行をまたいだ中央値を取る
export function buildWeights(logs) {
    const samples = {};
    for (const log of logs) {
        for (const [name, seconds] of Object.entries(log)) (samples[name] ||= []).push(seconds);
    }
    const medians = Object.fromEntries(Object.entries(samples).map(([name, values]) => [name, median(values)]));
    const all = Object.values(medians);
    const defaultWeight = all.length ? Math.max(1, Math.round(median(all))) : 5;
    const weights = {};
    for (const name of Object.keys(medians).sort()) {
        const seconds = Math.round(medians[name]);
        if (seconds >= MIN_SECONDS) weights[name] = seconds;
    }
    return { weights, defaultWeight, count: all.length, total: all.reduce((a, b) => a + b, 0) };
}

function collectFiles(paths) {
    return paths.flatMap((p) => (statSync(p).isDirectory() ? readdirSync(p).map((f) => join(p, f)) : [p]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const write = args[0] === '--write';
    const files = collectFiles(write ? args.slice(1) : args);
    if (files.length === 0) {
        console.error('使い方: node scripts/make-test-weights.mjs [--write] <ログのファイルかフォルダ>...');
        process.exit(1);
    }
    const { weights, defaultWeight, count, total } = buildWeights(files.map((f) => parseLog(readFileSync(f, 'utf8'))));
    const out = `{\n${Object.entries(weights).map(([k, v]) => `  ${JSON.stringify(k)}: ${v}`).join(',\n')}\n}\n`;
    console.error(`ログ ${files.length} 個、ゲームと部品 ${count} 個、表に入れたもの ${Object.keys(weights).length} 個（${MIN_SECONDS} 秒以上）`);
    console.error(`DEFAULT_WEIGHT（中央値）= ${defaultWeight}、1回分の合計 ${Math.round(total)} 秒`);
    if (write) {
        writeFileSync(fileURLToPath(new URL('./test-weights.json', import.meta.url)), out);
        console.error('scripts/test-weights.json を書き換えました。scripts/test-shards.mjs の DEFAULT_WEIGHT も上の値に直してください');
    } else {
        process.stdout.write(out);
    }
}
