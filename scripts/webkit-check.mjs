// 全ゲームのタイトルと遊び始めの画面を、WebKit（iPhone の Safari に近い環境）で iPhone の大きさで開いて確かめる
// - 見るのは、読み込みの失敗・横のはみ出し・画面の外の主なボタン・主なボタンがないこと・コンソールのエラー・開始できないこと
//   （押す場所の大きさ・重なり・音は layout-check.mjs（Chrome）が見る。結果の形と表は layout-check に合わせる）
// - Playwright の WebKit を使う。依存には足さないので、手元では流さず Actions（webkit-check.yml）で流す
//   別の場所に入れた Playwright は、環境変数 PLAYWRIGHT_DIR（その package.json のあるフォルダ）で指す
// 使い方:
//   node scripts/webkit-check.mjs [ゲーム…] [--site _site] [--shard 1/4] [--jobs 3] [--out <フォルダ>]
//   node scripts/webkit-check.mjs --report <フォルダ>   分けて流した results.json を集めて、表を出す
// 失敗があれば終了コード1（道具が動かなければ2）
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listGames } from './lib/games.mjs';
import { startStaticServer } from './lib/static-server.mjs';
import { call, collectSnapshot, gameConfig, resolveFile, settle } from './layout-check.mjs';
import {
    KINDS, SIZES, evaluatePlay, evaluateTitle, formatMarkdown, issue, parseArgs, phoneSize, resultStatus, shardGames, summarize
} from './layout-check-rules.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEVICE = 'iPhone 13';

// この検査で数える問題の種類
export const CHECKED_KINDS = ['load', 'h-overflow', 'offscreen', 'missing', 'console-error', 'request-failed', 'start-failed'];
export const checkedIssues = (issues) => issues.filter((item) => CHECKED_KINDS.includes(item.kind));

// 表の見出しだけを差し替える
export const webkitMarkdown = (results) => formatMarkdown(results).replace('# 画面の検査の結果', '# WebKit（iPhone の大きさ）の検査の結果');

// 検査のサイトには対戦サーバーがないので、手元のサーバーにつながらないエラーは数えない（Chrome の検査でも数えない）
export const isServerMissing = (text) => /^WebSocket connection to 'wss?:\/\/(?:localhost|127\.0\.0\.1)[:/]/.test(text);

// 外への要求の代わりに返す、空の中身の種類
export const emptyTypeOf = (resourceType) => ({ stylesheet: 'text/css', script: 'text/javascript' }[resourceType] ?? 'text/plain');

function loadPlaywright() {
    const dir = process.env.PLAYWRIGHT_DIR ? resolve(process.env.PLAYWRIGHT_DIR) : root;
    try {
        return createRequire(join(dir, 'package.json'))('playwright');
    } catch {
        throw new Error('Playwright がありません（Actions の webkit-check.yml で流すか、PLAYWRIGHT_DIR で入れた場所を指す）');
    }
}

// 目当ての要素を画面の中に出して、真ん中の座標を返す
function markedCenter(role) {
    const el = window.__layoutCheck.marked[role]?.[0];
    if (!el || !el.isConnected) return null;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

async function checkOne(browser, userAgent, baseUrl, config, { out, timeout }) {
    const sizeName = phoneSize(config.primary);
    const size = SIZES[sizeName];
    const started = Date.now();
    const issues = [];
    const shots = [];
    let problems = [];
    let phase = 'title';
    let context = null;
    let page = null;
    const takeErrors = () => {
        issues.push(...problems.map(([kind, text]) => issue(phase, kind, text)));
        problems = [];
    };
    const shoot = async () => {
        if (!out || !page) return;
        const file = `${config.game}-${sizeName}-${phase}.png`;
        await page.screenshot({ path: join(out, file), timeout: 10000 });
        shots.push(file);
    };
    const run = async () => {
        context = await browser.newContext({
            viewport: { width: size.width, height: size.height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent, reducedMotion: 'reduce'
        });
        // 外への要求（字体など）は、空の中身を返す（オフラインと同じ結果にして、止めたことをエラーに数えない）
        await context.route((url) => url.origin !== baseUrl && /^https?:$/.test(url.protocol), (route) => route.fulfill({
            status: 200, contentType: emptyTypeOf(route.request().resourceType()), headers: { 'access-control-allow-origin': '*' }, body: ''
        }));
        await context.addInitScript(() => { window.__layoutCheck = { contexts: [], players: [], marked: {} }; });
        page = await context.newPage();
        page.on('pageerror', (error) => problems.push(['console-error', `例外：${String(error.message).split('\n')[0]}`]));
        page.on('console', (message) => { if (message.type() === 'error' && !isServerMissing(message.text())) problems.push(['console-error', `console.error：${message.text().split('\n')[0]}`]); });
        page.on('response', (response) => { if (response.status() >= 400) problems.push(['request-failed', `${response.status()} ${new URL(response.url()).pathname}`]); });
        page.on('requestfailed', (request) => {
            const reason = request.failure()?.errorText ?? '';
            if (request.url().startsWith(baseUrl) && !/cancel/i.test(reason)) problems.push(['request-failed', `${reason} ${new URL(request.url()).pathname}`]);
        });
        await page.goto(`${baseUrl}/${config.game}/`, { waitUntil: 'load', timeout: 15000 });
        await page.evaluate(call(settle, 4000));
        // 一覧へのリンクを開閉の中に置くゲーム（portalOpen）のリンクは、layout-check が確かめる
        const roles = ['bgm', 'start', 'help', ...(config.portalOpen ? [] : ['portal'])];
        const optional = [...(config.noStart ? ['start'] : []), ...(config.selectors.bgm.length === 0 ? ['bgm'] : [])];
        const title = await page.evaluate(call(collectSnapshot, { ...size, selectors: config.selectors, roles, noStartFallback: config.noStart }));
        issues.push(...checkedIssues(evaluateTitle(title, { roles, optional })));
        takeErrors();
        if (issues.length > 0) await shoot();

        if (title.elements.start.length === 0) return;
        phase = 'play';
        const before = issues.length;
        const point = await page.evaluate(call(markedCenter, 'start'));
        if (point) await page.touchscreen.tap(point.x, point.y);
        await page.waitForTimeout(400);
        await page.evaluate(call(settle, 4000));
        const play = await page.evaluate(call(collectSnapshot, { ...size, selectors: config.selectors, roles: ['start'], keepStart: true }));
        if (play.elements.start.some((el) => el.inView && !el.covered)) issues.push(issue('play', 'start-failed', '開始のボタンを押しても、タイトル画面のまま'));
        else issues.push(...checkedIssues(evaluatePlay(play, { bgm: false })));
        takeErrors();
        if (issues.length > before) await shoot();
    };
    let timer;
    try {
        for (const message of config.errors) issues.push(issue('title', 'load', message));
        await Promise.race([
            run(),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`時間切れ（${timeout / 1000} 秒）`)), timeout); })
        ]);
    } catch (error) {
        issues.push(issue(phase, 'load', String(error.message).split('\n')[0]));
        takeErrors();
        await shoot().catch(() => {});
    } finally {
        clearTimeout(timer);
        await context?.close().catch(() => {});
    }
    return {
        game: config.game, size: sizeName, orientation: config.orientation, infoOnly: false,
        status: resultStatus(issues), issues, audio: null, found: {}, shots, ms: Date.now() - started
    };
}

function collectResults(dir) {
    return readdirSync(dir, { recursive: true })
        .filter((name) => String(name).endsWith('results.json'))
        .flatMap((name) => JSON.parse(readFileSync(join(dir, String(name)), 'utf8')).results ?? []);
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    if (options.report) {
        const results = collectResults(options.report);
        console.log(webkitMarkdown(results));
        if (results.length === 0) process.exitCode = 2;
        else process.exitCode = results.some((r) => r.status === 'fail') ? 1 : 0;
        return;
    }
    const gamesDir = join(root, 'games');
    const all = listGames(gamesDir);
    const unknown = options.games.filter((game) => !all.includes(game));
    if (unknown.length > 0) throw new Error(`ゲームがありません: ${unknown.join(', ')}`);
    const games = shardGames(options.games.length > 0 ? options.games : all, options.shard);
    const site = options.site ? resolve(options.site) : null;
    if (site && !existsSync(join(site, 'index.html'))) throw new Error(`${options.site} に index.html がありません（先に node scripts/build-site.mjs）`);
    const out = resolve(options.out ?? mkdtempSync(join(tmpdir(), 'asobiba-webkit-check-')));
    mkdirSync(out, { recursive: true });

    const { webkit, devices } = loadPlaywright();
    const server = await startStaticServer((pathname) => resolveFile(pathname, site)); // ポートは OS が空きを選ぶ
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const results = [];
    let browser = null;
    let launching = null;
    const browserNow = async () => {
        if (browser?.isConnected()) return browser;
        launching ??= webkit.launch().then((launched) => { browser = launched; launching = null; return launched; });
        return launching;
    };
    try {
        await browserNow();
        let next = 0;
        const worker = async () => {
            while (next < games.length) {
                const config = gameConfig(games[next++]);
                const result = await checkOne(await browserNow(), devices[DEVICE].userAgent, baseUrl, config, { out, timeout: options.timeout });
                results.push(result);
                const reasons = result.issues.map((item) => KINDS[item.kind]?.label ?? item.kind);
                console.log(`${result.status === 'fail' ? 'NG  ' : 'OK  '} ${result.game} ${result.size}${reasons.length > 0 ? `：${[...new Set(reasons)].join('・')}` : ''}`);
            }
        };
        await Promise.all(Array.from({ length: Math.min(options.jobs, games.length) }, worker));
    } finally {
        await browser?.close();
        server.closeAllConnections();
        await new Promise((done) => server.close(done));
    }
    writeFileSync(join(out, 'results.json'), `${JSON.stringify({ shard: options.shard, results }, null, 2)}\n`);
    writeFileSync(join(out, 'results.md'), `${webkitMarkdown(results)}\n`);
    const s = summarize(results);
    console.log(`\n${s.games} 本：OK ${s.ok}・NG ${s.fail}`);
    console.log(`結果：${join(out, 'results.md')}`);
    process.exitCode = s.fail > 0 ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main().catch((error) => {
        console.error(error.message);
        process.exitCode = 2;
    }).finally(() => process.exit());
}
