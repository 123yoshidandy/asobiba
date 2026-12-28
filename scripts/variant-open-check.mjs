// 一覧の遊び方のリンク（#asobi=名前）で開くと、タイトル画面でその遊び方が選ばれることを、全件で確かめる（ヘッドレス Chrome）
// 対応表は build-site.mjs が _site/<ゲーム>/index.html に足したもの（作り方は scripts/portal/variant-choices.mjs）
// 使い方（先に node scripts/build-site.mjs）:
//   node scripts/variant-open-check.mjs chess go        指定したゲームだけ
//   node scripts/variant-open-check.mjs --shard 1/4     4つに分けた1つ目（CI）。--jobs で同時に開く数、--site で配るフォルダ（既定 _site）
// 選ばれないものがあれば、一覧で出して終了コード1
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveFile, startChrome } from './layout-check.mjs';
import { parseArgs, shardGames, SIZES } from './layout-check-rules.mjs';
import { variantHref } from './portal/filter.js';
import { isChosen } from './portal/variant-open.js';
import { listGames } from './lib/games.mjs';
import { startStaticServer } from './lib/static-server.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOAD_MS = 15000;
const CHOSEN_MS = 5000; // JS が作る選択肢を待つ時間（variant-open.js は 2 秒まで待つ）

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// _site に足した対応表（ないゲームは null）
export const choicesOf = (html) => {
    const found = html.match(/<script type="application\/json" id="asobi-choices">([^<]*)<\/script>/);
    return found ? JSON.parse(found[1]) : null;
};

// ページの中で、対象ごとに選ばれているか（ないときは null）を返す式
const stateExpr = (selectors) => `(() => {
    const isChosen = ${isChosen.toString()};
    return ${JSON.stringify(selectors)}.map((selector) => { const el = document.querySelector(selector); return el ? isChosen(el) : null; });
})()`;

// 1件ごとに新しいコンテキストで開く（前の件で保存した設定を持ち越さない）
async function checkOne(chrome, baseUrl, { game, name, selector }) {
    const selectors = [selector].flat();
    const errors = [];
    let loaded = false;
    const { browserContextId } = await chrome.cdp('Target.createBrowserContext', { disposeOnDetach: true });
    let sessionId = null;
    const within = (promise, ms) => Promise.race([promise, sleep(ms).then(() => { throw new Error('返事がない'); })]);
    try {
        const { targetId } = await chrome.cdp('Target.createTarget', { url: 'about:blank', browserContextId });
        ({ sessionId } = await chrome.cdp('Target.attachToTarget', { targetId, flatten: true }));
        chrome.listeners.set(sessionId, (method, params) => {
            if (method === 'Page.loadEventFired') loaded = true;
            else if (method === 'Runtime.exceptionThrown') errors.push((params.exceptionDetails.exception?.description ?? params.exceptionDetails.text ?? '').split('\n')[0]);
        });
        const size = SIZES.portrait;
        for (const [method, params] of [
            ['Page.enable', {}], ['Runtime.enable', {}], ['Network.enable', {}],
            ['Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] }],
            ['Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: true }]
        ]) await within(chrome.cdp(method, params, sessionId), LOAD_MS);
        await within(chrome.cdp('Page.navigate', { url: `${baseUrl}/${variantHref(`${game}/`, name)}` }, sessionId), LOAD_MS);
        for (const end = Date.now() + LOAD_MS; !loaded;) {
            if (Date.now() > end) throw new Error('読み込みが終わらない');
            await sleep(50);
        }
        let states = [];
        for (const end = Date.now() + CHOSEN_MS; Date.now() < end; await sleep(100)) {
            const result = await within(chrome.cdp('Runtime.evaluate', { expression: stateExpr(selectors), returnByValue: true }, sessionId), LOAD_MS);
            states = result.result.value ?? [];
            if (states.length > 0 && states.every((state) => state === true)) return null;
        }
        const reason = selectors.map((one, i) => `${one} が${states[i] === null || states[i] === undefined ? 'ない' : states[i] ? '選ばれた' : '選ばれていない'}`).join('、');
        return [reason, ...errors.slice(0, 2)].join(' / ');
    } catch (error) {
        return [error.message, ...errors.slice(0, 2)].join(' / ');
    } finally {
        if (sessionId) chrome.listeners.delete(sessionId);
        await chrome.cdp('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
    }
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    const site = resolve(options.site ?? join(root, '_site'));
    if (!existsSync(join(site, 'index.html'))) throw new Error(`${site} に index.html がありません（先に node scripts/build-site.mjs）`);
    const all = options.games.length > 0 ? options.games : listGames(join(root, 'games'));
    const tasks = shardGames(all, options.shard).flatMap((game) => {
        const choices = choicesOf(readFileSync(join(site, game, 'index.html'), 'utf8'));
        return Object.entries(choices ?? {}).map(([name, selector]) => ({ game, name, selector }));
    });
    const server = await startStaticServer((pathname) => resolveFile(pathname, site));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const failures = [];
    let chrome = null;
    try {
        chrome = await startChrome();
        let next = 0;
        const worker = async () => {
            while (next < tasks.length) {
                const task = tasks[next++];
                const reason = await checkOne(chrome, baseUrl, task);
                if (reason) {
                    failures.push({ ...task, reason });
                    console.log(`NG ${task.game}：${task.name}（${reason}）`);
                }
            }
        };
        await Promise.all(Array.from({ length: Math.min(options.jobs, tasks.length) }, worker));
    } finally {
        await chrome?.close();
        server.closeAllConnections();
        await new Promise((done) => server.close(done));
    }
    console.log(`遊び方のリンク：${tasks.length} 件中、選ばれない ${failures.length} 件`);
    if (failures.length > 0) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main();
