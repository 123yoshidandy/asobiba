// 画面を開いたまま何局も続けたときに、メモリ・タイマー・イベントの受け取りが増え続けないかを測る（ヘッドレス Chrome）
// 使い方: node scripts/long-play.mjs [ゲーム…] [--site _site] [--shard 1/8] [--jobs 3] [--rounds 10] [--out <フォルダ>]
//         node scripts/long-play.mjs --report <フォルダ>
// - 1局は、終局の画面の検査（end-check.mjs）で作る「終局の手前の保存」を「続きから」で開き、結果が出るまで。読み込み直さずに、
//   結果の画面からホームに戻って繰り返す
// - 局が終わるたびに、ごみ集めをしてから、使っているメモリ・DOM の数・イベントの受け取りの数・待っているタイマーの数を測る
// - 1局目は準備（部品の読み込み）とみなして外し、2局目からの増え方を見る
// - 進行役（game-controller.js）のないゲームは対象外。知らせるだけで終了コードは0。CI（long-play.yml）で手で流す
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepare, visibleExpr, clickExpr, STORAGE_EXPR, RESUME, FINAL, RESULT, NEXT_TEXT } from './end-check.mjs';
import { findSave } from './end-check-rules.mjs';
import { gameConfig, resolveFile, startChrome } from './layout-check.mjs';
import { SIZES, phoneSize } from './layout-check-rules.mjs';
import { listGames, publicDirOf } from './lib/games.mjs';
import { startStaticServer } from './lib/static-server.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const gamesDir = join(root, 'games');

const GAME_TIMEOUT = 420000;  // 1本の上限（札を出すまで CPU が長く待つゲームは、1局に20秒ほどかかる）
const ROUND_TIMEOUT = 45000;  // 1局が終わるまで待つ上限
const STALL_MS = 8000;        // 記録がこれだけ変わらなければ、「次へ」を探して押す
const STUCK_MS = 30000;       // 押すものもないまま、これだけ変わらなければ止まったとみなす（CPU は20秒ほど待つことがある）
const RETRIES = 3;            // 終局しないとき、残りを短く切り直す回数の上限
const MIN_SAMPLES = 5;        // 増え方を見るのに要る、準備の1局を除いた局数
export const HOME = ['#result-home', '[data-act="home"]', '[data-action="home"]', '#home', '#home-btn', '#menu-button'];

// 1局あたりの増え方が、これを超えて増え続けたら挙げる
export const METRICS = {
    heap: { label: 'メモリ', limit: 200 * 1024, format: (v) => `${Math.round(v / 1024)}KB` },
    nodes: { label: 'DOM の数', limit: 20, format: (v) => String(Math.round(v)) },
    listeners: { label: 'イベントの受け取り', limit: 2, format: (v) => v.toFixed(1) },
    timers: { label: 'タイマー', limit: 0.5, format: (v) => v.toFixed(1) }
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function slope(values) {
    const mid = (values.length - 1) / 2;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    let top = 0;
    let bottom = 0;
    values.forEach((v, i) => { top += (i - mid) * (v - mean); bottom += (i - mid) ** 2; });
    return bottom ? top / bottom : 0;
}

// 準備の1局を除いて、全体でも後半でも増えているものを「増え続ける」とする
export function growth(samples) {
    const body = samples.slice(1);
    if (body.length < MIN_SAMPLES) return null;
    return Object.fromEntries(Object.entries(METRICS).map(([key, { limit }]) => {
        const values = body.map((s) => s[key]);
        const perRound = slope(values);
        const later = slope(values.slice(Math.floor(values.length / 2)));
        return [key, { perRound, growing: perRound > limit && later > limit / 2 }];
    }));
}

// ページを読み込む前に入れて、待っているタイマーを数える
function countTimers() {
    const timers = new Set();
    for (const [set, clear, repeat] of [['setTimeout', 'clearTimeout', false], ['setInterval', 'clearInterval', true], ['requestAnimationFrame', 'cancelAnimationFrame', false]]) {
        const original = window[set].bind(window);
        const originalClear = window[clear].bind(window);
        const prefix = set === 'requestAnimationFrame' ? 'f' : 't';
        window[set] = (fn, ...args) => {
            if (typeof fn !== 'function') return original(fn, ...args);
            const id = original((...given) => {
                if (!repeat) timers.delete(prefix + id);
                fn(...given);
            }, ...args);
            timers.add(prefix + id);
            return id;
        };
        window[clear] = (id) => {
            timers.delete(prefix + id);
            originalClear(id);
        };
    }
    window.__longPlayTimers = () => timers.size;
}

async function checkGame(chrome, baseUrl, game, { rounds }) {
    const started = Date.now();
    const samples = [];
    const done = (status, reason = '') => ({ game, status, reason, samples, growth: growth(samples), ms: Date.now() - started });
    if (!existsSync(join(publicDirOf(gamesDir, game), 'js', 'game-controller.js'))) return done('skip', '進行役（game-controller.js）がない');
    const config = gameConfig(game);
    if (config.noStart) return done('skip', '開始のボタンがない');
    const size = SIZES[phoneSize(config.primary)];
    const { browserContextId } = await chrome.cdp('Target.createBrowserContext', { disposeOnDetach: true });
    let sessionId = null;
    let loaded = false;
    const left = () => Math.max(500, started + GAME_TIMEOUT - Date.now());
    const evaluate = async (expression) => {
        const result = await Promise.race([
            chrome.cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId),
            sleep(left()).then(() => { throw new Error(`時間切れ（${GAME_TIMEOUT / 1000} 秒）`); })
        ]);
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
        return result.result.value;
    };
    const waitFor = async (check, ms) => {
        const end = Date.now() + Math.min(ms, left());
        while (Date.now() < end) {
            const value = await check();
            if (value) return value;
            await sleep(200);
        }
        return null;
    };
    try {
        const { targetId } = await chrome.cdp('Target.createTarget', { url: 'about:blank', browserContextId });
        ({ sessionId } = await chrome.cdp('Target.attachToTarget', { targetId, flatten: true }));
        chrome.listeners.set(sessionId, (method) => {
            if (method === 'Page.loadEventFired') loaded = true;
            // 「やめますか」の確かめは、受けて進む
            if (method === 'Page.javascriptDialogOpening') chrome.cdp('Page.handleJavaScriptDialog', { accept: true }, sessionId).catch(() => {});
        });
        for (const [method, params] of [
            ['Page.enable', {}], ['Runtime.enable', {}], ['Network.enable', {}], ['Performance.enable', {}], ['HeapProfiler.enable', {}],
            ['Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] }],
            ['Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: true }],
            ['Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }],
            ['Emulation.setFocusEmulationEnabled', { enabled: true }],
            ['Page.addScriptToEvaluateOnNewDocument', { source: `(${countTimers.toString()})()` }]
        ]) await chrome.cdp(method, params, sessionId);

        await chrome.cdp('Page.navigate', { url: `${baseUrl}/${game}/` }, sessionId);
        if (!await waitFor(() => loaded, 15000)) return done('skip', '読み込みが終わらない');
        if (!await waitFor(() => evaluate(clickExpr(config.selectors.start, '開始|スタート|はじめる|始める')), 5000)) return done('skip', '開始のボタンが見つからない');
        const save = await waitFor(async () => findSave(await evaluate(STORAGE_EXPR)), 6000);
        if (!save) return done('skip', '開始の直後に「続きから」の保存がない');
        const spectate = Boolean(config.hints.endSpectate);
        let { data, reason } = await prepare(game, save.data, { spectate });
        if (!data) return done('skip', reason);
        let retries = 0;
        const key = JSON.stringify(save.key);
        const write = () => evaluate(`localStorage.setItem(${key}, ${JSON.stringify(JSON.stringify(data))})`);
        const read = () => evaluate(`localStorage.getItem(${key})`);
        const shown = (selectors) => evaluate(visibleExpr([config.hints.result, ...selectors].filter(Boolean)));
        await evaluate('window.__longPlay = true');

        for (let round = 1; round <= rounds; round++) {
            // 終局のあとは保存を書いてからホームに戻す（タイトルに「続きから」が出る）。対局の途中で戻ると上書きされるので、戻ったあとにも書く
            await write();
            await sleep(500);
            if (!await evaluate(clickExpr(HOME, '^(ホーム|タイトルへ)'))) return done('skip', 'ホームに戻るボタンがない');
            await sleep(500);
            await write();
            if (!await waitFor(() => evaluate(clickExpr(RESUME, '続きから')), 5000)) return done('skip', `ホームに戻っても「続きから」を押せない（${round} 局目）`);
            let last = await read();
            let since = Date.now();
            const over = await waitFor(async () => {
                const now = await read();
                if (now === null || await shown(FINAL)) return 'over';
                if (now !== last) {
                    last = now;
                    since = Date.now();
                } else if (Date.now() - since > STALL_MS) {
                    if (await evaluate(clickExpr(['.banner-next'], NEXT_TEXT))) since = Date.now();
                    else if (Date.now() - since > STUCK_MS) return 'stalled';
                }
                return null;
            }, ROUND_TIMEOUT);
            if (over !== 'over') {
                // 画面の CPU が手元と違う手を打って人の番で止まる・残りが長くて終わらないときは、今の局面から残りが短い保存を作り直して、同じ局をやり直す
                const raw = await read();
                const next = retries < RETRIES && raw && raw !== 'null' ? (await prepare(game, JSON.parse(raw), { shortest: true, spectate })).data : null;
                if (!next) return done('skip', `終局まで進まない（${round} 局目）`);
                data = next;
                retries++;
                round--;
                continue;
            }
            await waitFor(() => shown(RESULT), 10000);
            await sleep(1500); // 演出のタイマーが終わるのを待つ
            if (!await evaluate('window.__longPlay === true')) return done('skip', '途中でページを読み込み直す');
            await chrome.cdp('HeapProfiler.collectGarbage', {}, sessionId);
            await chrome.cdp('HeapProfiler.collectGarbage', {}, sessionId);
            const { metrics } = await chrome.cdp('Performance.getMetrics', {}, sessionId);
            const of = (name) => metrics.find((m) => m.name === name)?.value ?? 0;
            samples.push({ heap: of('JSHeapUsedSize'), nodes: of('Nodes'), listeners: of('JSEventListeners'), timers: await evaluate('window.__longPlayTimers()') });
        }
        return done('ok');
    } catch (error) {
        return done('skip', error.message.split('\n')[0]);
    } finally {
        if (sessionId) chrome.listeners.delete(sessionId);
        await chrome.cdp('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
    }
}

export function formatMarkdown(results) {
    const grown = (r) => Object.entries(r.growth ?? {}).filter(([, g]) => g.growing);
    const measured = results.filter((r) => r.growth);
    const bad = measured.filter((r) => grown(r).length)
        .sort((a, b) => grown(b).length - grown(a).length || b.growth.heap.perRound - a.growth.heap.perRound);
    const row = (r) => `| ${r.game} | ${grown(r).map(([key]) => METRICS[key].label).join('・') || '-'} | ${Object.entries(METRICS).map(([key, m]) => m.format(r.growth[key].perRound)).join(' | ')} | ${r.samples.length} |`;
    const head = [`| ゲーム | 増え続けるもの | ${Object.values(METRICS).map((m) => `${m.label}/局`).join(' | ')} | 局数 |`, '|---|---|---|---|---|---|---|'];
    const lines = ['## 続けて遊んだときの増え方', '', `測れた ${measured.length} 本・増え続ける ${bad.length} 本・対象外 ${results.length - measured.length} 本`, ''];
    if (bad.length) lines.push(...head, ...bad.map(row), '');
    const rest = measured.filter((r) => !grown(r).length).sort((a, b) => b.growth.heap.perRound - a.growth.heap.perRound);
    if (rest.length) lines.push('<details><summary>増え続けないもの</summary>', '', ...head, ...rest.map(row), '', '</details>', '');
    const reasons = new Map();
    for (const r of results.filter((x) => !x.growth)) reasons.set(r.reason, [...(reasons.get(r.reason) ?? []), r.game]);
    if (reasons.size) lines.push('### 対象外', '', ...[...reasons].map(([reason, games]) => `- ${reason}（${games.length}本）：${games.join(' ')}`));
    return lines.join('\n');
}

export function parseArgs(argv) {
    const args = { games: [], site: null, shard: null, jobs: 3, rounds: 10, out: null, report: null };
    const rest = [...argv];
    while (rest.length > 0) {
        const arg = rest.shift();
        if (arg === '--jobs' || arg === '--rounds') {
            const value = Number(rest.shift());
            if (!(Number.isInteger(value) && value > 0)) throw new Error(`${arg} は正の整数`);
            args[arg.slice(2)] = value;
        } else if (['--site', '--out', '--report'].includes(arg)) args[arg.slice(2)] = rest.shift();
        else if (arg === '--shard') {
            const [index, total] = rest.shift().split('/').map(Number);
            if (!(index >= 1 && index <= total)) throw new Error('--shard は 1/8 のように書く');
            args.shard = { index, total };
        } else if (arg.startsWith('--')) throw new Error(`知らない引数です: ${arg}`);
        else args.games.push(arg);
    }
    return args;
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.report) {
        const results = readdirSync(args.report, { recursive: true })
            .filter((name) => String(name).endsWith('results.json'))
            .flatMap((name) => JSON.parse(readFileSync(join(args.report, String(name)), 'utf8')).results);
        return console.log(formatMarkdown(results));
    }
    const all = listGames(gamesDir);
    const unknown = args.games.filter((game) => !all.includes(game));
    if (unknown.length) throw new Error(`ゲームがありません: ${unknown.join(', ')}`);
    const games = (args.games.length ? args.games : all).filter((_, i) => !args.shard || i % args.shard.total === args.shard.index - 1);
    const site = args.site ? resolve(args.site) : null;
    const server = await startStaticServer((pathname) => resolveFile(pathname, site));
    const results = [];
    let chrome = null;
    try {
        chrome = await startChrome();
        let next = 0;
        const worker = async () => {
            while (next < games.length) {
                const result = await checkGame(chrome, `http://127.0.0.1:${server.address().port}`, games[next++], args);
                results.push(result);
                console.log(`${result.status === 'ok' ? 'OK    ' : '対象外'} ${result.game} ${(result.ms / 1000).toFixed(1)}s ${result.samples.length}局${result.reason ? `：${result.reason}` : ''}`);
            }
        };
        await Promise.all(Array.from({ length: Math.min(args.jobs, games.length) }, worker));
    } finally {
        await chrome?.close();
        server.closeAllConnections();
        await new Promise((r) => server.close(r));
    }
    console.log(formatMarkdown(results));
    if (args.out) {
        mkdirSync(args.out, { recursive: true });
        writeFileSync(join(args.out, 'results.json'), JSON.stringify({ results }, null, 1));
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
