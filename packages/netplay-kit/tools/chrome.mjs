/**
 * 通し試験の道具：ヘッドレス Chrome を DevTools Protocol で操作する（Node 22 標準の WebSocket を使い、依存なし）
 * 2人分のページを開いて、オンライン対戦を部屋の作成から最後まで動かすときに使う。各ゲームにはコピーしない
 *
 * 使い方:
 *   import { launchChrome } from '<netplay-kit>/tools/chrome.mjs';
 *   const chrome = await launchChrome();
 *   const a = await chrome.openPage('http://localhost:8089/', { ready: 'typeof onlineState !== "undefined"' });
 *   const b = await chrome.openPage('http://127.0.0.1:8089/');   // 別のアドレスで開くと参加情報が混ざらない
 *   await a.eval(`document.querySelector('#create').click(); true`);
 *   await b.waitFor(`document.querySelector('#players').children.length === 2`);
 *   await a.shot('lobby.png');
 *   await chrome.close();
 *
 * 音は既定で消す（headless でも鳴る）。音を確かめたいときは launchChrome({ mute: false })
 * port: 0 にすると、Chrome が空いているポートを選ぶ（ほかの作業とぶつからない）
 * CI（Linux で環境変数 CI がある）では、サンドボックスなどを切る引数を自動で足す
 * DevTools のイベントは chrome.listeners.set(sessionId, (method, params) => {}) で受け取る
 */

import fs from 'node:fs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const CHROME_PATHS = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
].filter(Boolean);

export const findChrome = () => CHROME_PATHS.find(p => fs.existsSync(p)) ?? null;

// CI で足す引数。Ubuntu 24.04 は、権限のないユーザー名前空間を制限していて、Chrome のサンドボックスが使えない
export const ciChromeArgs = () => (process.platform === 'linux' && process.env.CI
    ? ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
    : []);

// node が close を呼ばずに終わるとき（process.exit・未処理の例外）にも、起動した Chrome を止める
const running = new Set();
process.on('exit', () => running.forEach(cleanup => cleanup()));

// Chrome を起動して、DevTools Protocol につなぐ
// close() は Chrome の終了を待ち（killTimeout ミリ秒で SIGKILL）、一時的なユーザーデータのディレクトリを消す
// args は足す引数。launchTimeout は起動を待つ上限、timeoutMs は DevTools への1回の要求を待つ上限（0 は上限なし）
export async function launchChrome({ port = 9333, headless = true, mute = true, killTimeout = 5000, chromePath = findChrome(), args = [], launchTimeout = 10000, timeoutMs } = {}) {
    if (!chromePath) throw new Error('Chrome が見つかりません。CHROME_PATH で場所を指定してください');
    // 使われているポートで起動すると、前に残った Chrome につながってしまい、close でもそれを止められない
    if (port !== 0 && await fetchJson(`http://127.0.0.1:${port}/json/version`).then(() => true, () => false)) {
        throw new Error(`ポート ${port} はすでに使われています。前の Chrome が残っていないか pgrep -fl 'remote-debugging-port=${port}' で確かめてください`);
    }
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'netplay-chrome-'));
    const child = spawn(chromePath, [
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        ...(headless ? ['--headless=new'] : []),
        ...(mute ? ['--mute-audio'] : []),
        ...ciChromeArgs(),
        ...args
    ], { stdio: 'ignore' });

    let alive = true;
    const exited = new Promise(resolve => {
        child.once('exit', resolve);
        child.once('error', resolve); // 起動できなかったときは exit が来ない
    }).then(() => { alive = false; });
    // Chrome の子プロセスが書き終わるまで ENOTEMPTY になることがあるので、やり直す
    // 消せなくても close は投げない（呼び出し側の finally の続きを止めないため）
    const removeProfile = () => {
        try {
            fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
        } catch (error) {
            console.warn(`Chrome のユーザーデータのディレクトリを消せませんでした: ${profile} (${error.code ?? error.message})`);
        }
    };
    // node の終わり際は Chrome の終了を待てないので、少し待ってから消す役を切り離して残す
    const cleanup = () => {
        if (alive) child.kill('SIGKILL');
        spawn('sh', ['-c', 'sleep 2; rm -rf "$0"', profile], { detached: true, stdio: 'ignore' }).unref();
    };
    running.add(cleanup);

    const stop = async () => {
        running.delete(cleanup);
        if (alive) {
            child.kill();
            const timer = setTimeout(() => { if (alive) child.kill('SIGKILL'); }, killTimeout);
            await exited;
            clearTimeout(timer);
        }
        removeProfile();
    };

    let chrome;
    try {
        const url = port === 0
            ? await waitForPortFile(path.join(profile, 'DevToolsActivePort'), launchTimeout, () => alive)
            : (await waitForJson(`http://127.0.0.1:${port}/json/version`, launchTimeout, () => alive)).webSocketDebuggerUrl;
        chrome = await connectChrome(url, { timeoutMs });
    } catch (error) {
        await stop();
        throw error;
    }
    const close = chrome.close;
    chrome.close = async () => {
        try {
            await close();
        } finally {
            await stop();
        }
    };
    return chrome;
}

const CDP_TIMEOUT_MS = 30000; // DevTools への1回の要求を待つ上限

// 起動している Chrome につなぐ
export async function connectChrome(webSocketDebuggerUrl, { timeoutMs: defaultTimeoutMs = CDP_TIMEOUT_MS } = {}) {
    const ws = new WebSocket(webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        ws.addEventListener('open', resolve);
        ws.addEventListener('error', () => reject(new Error('Chrome につなげませんでした')));
    });

    let nextId = 0;
    const pending = new Map();
    const consoleListeners = new Map(); // sessionId → ページのコンソールに出た内容を受け取る関数
    const exceptionListeners = new Map(); // sessionId → ページで捕まらなかった例外を受け取る関数
    const listeners = new Map(); // sessionId → (method, params) で、そのタブの全部のイベントを受け取る関数
    const failPending = (error, sessionId) => {
        for (const [id, entry] of pending) {
            if (sessionId && entry.sessionId !== sessionId) continue;
            pending.delete(id);
            entry.reject(error);
        }
    };
    ws.addEventListener('message', (event) => {
        const message = JSON.parse(event.data);
        if (message.method && message.sessionId) listeners.get(message.sessionId)?.(message.method, message.params);
        if (message.method === 'Inspector.targetCrashed') {
            // タブが落ちると返事が来ないので、そのタブの要求を待つのをやめる
            failPending(new Error('タブが落ちました（メモリ不足など）'), message.sessionId);
        } else if (message.id && pending.has(message.id)) {
            const { resolve, reject } = pending.get(message.id);
            pending.delete(message.id);
            if (message.error) reject(new Error(JSON.stringify(message.error)));
            else resolve(message.result);
        } else if (message.method === 'Runtime.consoleAPICalled') {
            const text = message.params.args.map(arg => arg.value ?? arg.description).join(' ');
            consoleListeners.get(message.sessionId)?.(`${message.params.type}: ${text}`);
        } else if (message.method === 'Runtime.exceptionThrown') {
            const details = message.params.exceptionDetails;
            exceptionListeners.get(message.sessionId)?.(details.exception?.description ?? details.text);
        }
    });
    // 要求には時間の上限を付け、Chrome が落ちて（ソケットが閉じて）も待ち続けないようにする
    const cdp = (method, params = {}, sessionId, timeoutMs = defaultTimeoutMs) => new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = timeoutMs > 0 ? setTimeout(() => {
            pending.delete(id);
            reject(new Error(`Chrome の返事がありません（${timeoutMs}ms）: ${method}`));
        }, timeoutMs) : null;
        pending.set(id, {
            sessionId,
            resolve: value => { clearTimeout(timer); resolve(value); },
            reject: error => { clearTimeout(timer); reject(error); }
        });
        try {
            ws.send(JSON.stringify({ id, method, params, sessionId }));
        } catch (error) {
            pending.get(id)?.reject(error);
            pending.delete(id);
        }
    });
    ws.addEventListener('close', () => failPending(new Error('Chrome との接続が閉じました')));

    // ページを開く。ready に式を渡すと、それが true になるまで待つ（画面の準備ができるまで）
    // mobile: true でスマホの画面の大きさ（width・height）にする
    async function openPage(url, { ready = 'true', mobile = true, width = 375, height = 667, onConsole = null, onException = null } = {}) {
        const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
        const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
        await cdp('Inspector.enable', {}, sessionId);
        await cdp('Page.enable', {}, sessionId);
        await cdp('Runtime.enable', {}, sessionId);
        // ファイルを直したあとの試験で、古い JS をキャッシュから読まないようにする
        await cdp('Network.enable', {}, sessionId);
        await cdp('Network.setCacheDisabled', { cacheDisabled: true }, sessionId);
        if (onConsole) consoleListeners.set(sessionId, onConsole);
        if (onException) exceptionListeners.set(sessionId, onException);
        if (mobile) {
            await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true }, sessionId);
        }

        const page = {
            sessionId,
            cdp: (method, params) => cdp(method, params, sessionId),

            // ページの中で式を評価し、値を返す（Promise は待つ）
            async eval(expression) {
                const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
                if (result.exceptionDetails) throw new Error(`${expression}\n${JSON.stringify(result.exceptionDetails)}`);
                return result.result.value;
            },

            async goto(nextUrl, { ready: nextReady = ready } = {}) {
                await cdp('Page.navigate', { url: nextUrl }, sessionId);
                await page.waitFor(`document.readyState === "complete" && (${nextReady})`);
            },

            // 式が true になるまで待つ
            async waitFor(expression, timeout = 10000) {
                const start = Date.now();
                while (Date.now() - start < timeout) {
                    try {
                        if (await page.eval(expression)) return;
                    } catch {
                        // ページの切り替え中は評価できないことがある
                    }
                    await new Promise(resolve => setTimeout(resolve, 100));
                }
                throw new Error(`待ちきれませんでした: ${expression}`);
            },

            // 画面を PNG で保存する
            async shot(file) {
                const { data } = await cdp('Page.captureScreenshot', { format: 'png' }, sessionId);
                fs.writeFileSync(file, Buffer.from(data, 'base64'));
            },

            close: () => cdp('Target.closeTarget', { targetId })
        };
        await page.goto(url);
        return page;
    }

    // 閉じ終わるのを待つ（先に Chrome を止めると、閉じる手続きの返事が来ず、node が 30 秒ほど終わらない）
    const close = () => new Promise(resolve => {
        if (ws.readyState === WebSocket.CLOSED) return resolve();
        const timer = setTimeout(resolve, 2000);
        ws.addEventListener('close', () => { clearTimeout(timer); resolve(); });
        ws.close();
    });

    return {
        cdp,
        listeners,
        openPage,
        close
    };
}

async function fetchJson(url) {
    return (await fetch(url)).json();
}

// isAlive が false になったら（Chrome が落ちたら）、待たずにあきらめる
async function waitForJson(url, timeout = 10000, isAlive = () => true) {
    const start = Date.now();
    while (Date.now() - start < timeout && isAlive()) {
        try {
            return await fetchJson(url);
        } catch {
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    }
    throw new Error(`Chrome が起動しませんでした: ${url}`);
}

// Chrome が選んだポートと接続先は、プロファイルの DevToolsActivePort に2行で書かれる
async function waitForPortFile(file, timeout, isAlive) {
    const start = Date.now();
    while (Date.now() - start < timeout && isAlive()) {
        const [port, wsPath] = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : [];
        if (wsPath) return `ws://127.0.0.1:${port}${wsPath}`;
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('Chrome が起動しませんでした');
}

// 結果を「OK／NG 名前」の形で集める（最後に report() で表示し、NG があれば終了コード1）
export function createChecklist() {
    const results = [];
    return {
        ok(name, condition, info = '') {
            results.push({ name, ok: Boolean(condition), info });
        },
        report() {
            results.forEach(({ name, ok, info }) => console.log(`${ok ? 'OK' : 'NG'} ${name} ${info}`.trim()));
            const failed = results.filter(result => !result.ok).length;
            if (failed > 0) process.exitCode = 1;
            return failed === 0;
        }
    };
}
