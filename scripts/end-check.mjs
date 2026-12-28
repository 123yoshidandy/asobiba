// 対局を終局まで進めて、例外・console.error がなく、結果が出ることを確かめる（ヘッドレス Chrome。決まりは docs/standards.md の「終局の画面の検査」）
// 1. 画面で開始を押し、「続きから」の保存（席と設定）を読む
// 2. node で全部の席を CPU にして終局まで打たせる（scripts/end-check-sim.mjs）
// 3. 人の席の最後の操作の直後で切った保存を画面に入れて「続きから」で開く。残りは CPU が打ち、対局の途中から終局する
// 1人用のパズル（対局の進行役がなく、js/session.js と js/puzzles/ を持つ。packages/puzzle-kit の作り）は、
// node でヒントを当て続けて解き、最後の入力の手前で切った保存を「続きから」で開いて、最後の入力だけを画面に入れる
// 終わりの近くまで進める口（window.__app.debugSolve・debugFill）を持つ1人用は、解ける配りを node で決めて、
// 1手残しまで進めた保存を「続きから」で開き、残りを同じ口で打つ
// 使い方:
//   node scripts/end-check.mjs chess go                指定したゲームだけ
//   node scripts/end-check.mjs --site _site --shard 1/4 build-site.mjs で集めた _site/ を配り、4つに分けた1つ目（CI）
//   node scripts/end-check.mjs --report <フォルダ>      分けて流した results.json を集めて、表を出す
// 結果は --out のフォルダの results.json・results.md と、NG の画面の PNG。知らせるだけなので、NG があっても終了コード0（--strict で1）
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { gameConfig, resolveFile, startChrome, settle, collectSnapshot, call } from './layout-check.mjs';
import { SIZES, parseArgs, phoneSize, shardGames } from './layout-check-rules.mjs';
import { findSave, chooseCut, buildSave, buildSoloSave, hasFinishHook, withLevel, staticSkipReason, judge, judgeTitle, titleSizes, titleSheet, summarize, formatMarkdown } from './end-check-rules.mjs';
import { listGames, publicDirOf } from './lib/games.mjs';
import { startStaticServer } from './lib/static-server.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const gamesDir = join(root, 'games');

const GAME_TIMEOUT = 90000;   // 1本の上限
const SOLO_TIMEOUT = 45000;   // 1人用の1本の上限（CPU の手を待たない）
const SIM_TIMEOUT = 30000;    // node で打たせる1回の上限
const STALL_MS = 8000;        // 画面で記録がこれだけ変わらなければ、人の番で止まったとみなす
const ROUNDS = 5;             // 切り直して開き直す回数の上限
const RESULT_MS = 20000;   // 終局してから結果の窓が出るまで待つ上限
const NEXT_CLICKS = 6;        // 区切りの画面で「次へ」を押す回数の上限
const RESULT_GUARD_MS = 450;
export const LEVELS = ['easy', 'normal']; // やさしいで終局しないゲームは、ふつうで打たせ直す

export const RESUME = ['#resume', '#resume-button', '#resume-game', '#resume-play', '#resume-cpu'];
// 対局が終わったときにだけ出るもの（ゲームによって、結果の窓の id が違うので「もう一度」のボタンでも見る）
export const FINAL = ['#result[open]', '#result-dialog[open]', '#overlay-result', '#again', '[data-act="again"]'];
export const RESULT = [...FINAL, 'dialog[open][id*="result"]', '#result', '#result-dialog', '#result-overlay', '#overlay', '#again-board', '#result-open', '#result-button'];
// 局の区切りなど、押すと先へ進むボタンの文言
export const NEXT_TEXT = '次へ|つぎへ|次の.+へ|結果|^断る$';   // 断る：CPU から交換を持ちかけられて止まるゲーム

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function simulate(game, saved, level, task = 'end-check') {
    return new Promise((done) => {
        const worker = new Worker(new URL('./end-check-sim.mjs', import.meta.url), {
            workerData: { task, dir: join(publicDirOf(gamesDir, game), 'js'), saved, level },
            stdout: true,
            stderr: true
        });
        const finish = (result) => {
            clearTimeout(timer);
            worker.terminate();
            done(result);
        };
        const timer = setTimeout(() => finish({ error: '終局まで打たせると時間がかかりすぎる' }), SIM_TIMEOUT);
        worker.on('message', finish);
        worker.on('error', (error) => finish({ error: error.message.split('\n')[0] }));
    });
}

// 終局まで打たせて、画面で開く保存を作る
export async function prepare(game, saved, { spectate = false, ...options } = {}) {
    let reason = '';
    for (const level of LEVELS) {
        const { commands, error } = await simulate(game, saved, level);
        if (error) {
            reason = `node で終局まで進められない：${error}`;
            continue;
        }
        if (spectate) {
            // 席が CPU かどうかで乱数の進み方が変わるゲームは、人の席を作ると記録を再現できない。全員 CPU のまま、最後の1手を残して開く
            const data = withLevel(saved, level);
            data.commands = commands.slice(0, -1);
            data.players = data.players.map((p) => ({ ...p, isCPU: true }));
            return { data };
        }
        const plan = chooseCut(commands, saved.players, options);
        if (plan.reason) return { reason: plan.reason };
        return { data: buildSave(withLevel(saved, level), commands, plan, level, game) };
    }
    return { reason };
}

// ---- ページの中で動かす式

// endButton：結果の窓の id がそろっていないゲームのために、「もう一度」のボタンが見えることでも分かるようにする
export const visibleExpr = (selectors, { endButton = true } = {}) => `(() => [
    ...${JSON.stringify(selectors)}.flatMap((s) => [...document.querySelectorAll(s)]),
    ...(${endButton} ? [...document.querySelectorAll('button')].filter((b) => b.textContent.trim().endsWith('もう一度')) : [])
].some((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (let n = el; n; n = n.parentElement) {
        const style = getComputedStyle(n);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    }
    return true;
}))()`;

// 見えている最初の要素を押す。selectors になければ、文言で探す
export const clickExpr = (selectors, text) => `(() => {
    const shown = (el) => el.getClientRects().length > 0 && !el.disabled && getComputedStyle(el).visibility !== 'hidden';
    const found = ${JSON.stringify(selectors)}.flatMap((s) => [...document.querySelectorAll(s)]).find(shown)
        ?? [...document.querySelectorAll('dialog[open] button, button')].find((b) => shown(b) && new RegExp(${JSON.stringify(text)}).test(b.textContent.trim()));
    found?.click();
    return Boolean(found);
})()`;

export const STORAGE_EXPR = '(() => Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)]))()';

// 残り leave 手のところまで進める（debugFill があるゲームは、そちらを使う）
const hookExpr = (leave) => `(() => { const app = window.__app; (app.debugFill ?? app.debugSolve).call(app, ${leave}); return true; })()`;

// ---- 1つのゲーム

async function checkGame(chrome, baseUrl, game, { out }) {
    const started = Date.now();
    const config = gameConfig(game);
    let title = null;   // 保存ありのタイトル画面の結果。保存を作れなければ、対象外にする
    const done = (status, reason = '') => ({ game, status, reason, title: title ?? { status: 'skip', reason: reason || '保存を作れない' }, ms: Date.now() - started });
    const has = (file) => existsSync(join(publicDirOf(gamesDir, game), 'js', file));
    const hasController = has('game-controller.js');
    const solo = !hasController && has('session.js') && has(join('puzzles', 'registry.js'));
    const hook = !hasController && !solo && hasFinishHook(['main.js', 'ui.js'].filter(has).map((file) => readFileSync(join(publicDirOf(gamesDir, game), 'js', file), 'utf8')).join('\n'));
    const skip = staticSkipReason({ hasController, hasSolo: solo || hook, hasStart: !config.noStart });
    if (skip) return done('skip', skip);

    const size = SIZES[phoneSize(config.primary)];
    const errors = [];
    const { browserContextId } = await chrome.cdp('Target.createBrowserContext', { disposeOnDetach: true });
    let sessionId = null;
    let loaded = false;
    const limit = hasController ? GAME_TIMEOUT : SOLO_TIMEOUT;
    const left = () => Math.max(500, started + limit - Date.now());
    const evaluate = async (expression) => {
        const result = await Promise.race([
            chrome.cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId),
            sleep(left()).then(() => { throw new Error(`時間切れ（${limit / 1000} 秒）`); })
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
    const open = async (path) => {
        loaded = false;
        await chrome.cdp('Page.navigate', { url: `${baseUrl}/${game}/${path}` }, sessionId);
        if (!await waitFor(() => loaded, 15000)) throw new Error('読み込みが終わらない（15 秒）');
    };
    const resize = (s) => chrome.cdp('Emulation.setDeviceMetricsOverride', { width: s.width, height: s.height, deviceScaleFactor: 1, mobile: true }, sessionId);
    // タイトル画面の数値を、2つの大きさで集める（最後は小さい方の大きさのまま）
    const measureTitle = async (roles) => {
        const snapshots = [];
        for (const s of titleSizes(config.primary)) {
            await resize(s);
            await evaluate(call(settle, 4000));
            await evaluate('(() => { if (!window.__layoutCheck) window.__layoutCheck = { marked: {}, players: [], contexts: [] }; return true; })()');
            snapshots.push(await evaluate(call(collectSnapshot, { ...s, selectors: { ...config.selectors, resume: RESUME }, roles })));
        }
        return snapshots;
    };
    let observed = null;
    try {
        const { targetId } = await chrome.cdp('Target.createTarget', { url: 'about:blank', browserContextId });
        ({ sessionId } = await chrome.cdp('Target.attachToTarget', { targetId, flatten: true }));
        chrome.listeners.set(sessionId, (method, params) => {
            if (method === 'Runtime.exceptionThrown') {
                const d = params.exceptionDetails;
                errors.push(`例外：${(d.exception?.description ?? d.text ?? '').split('\n').slice(0, 2).join(' ')}`);
            } else if (method === 'Runtime.consoleAPICalled' && (params.type === 'error' || params.type === 'assert')) {
                errors.push(`console.error：${params.args.map((a) => a.value ?? a.description ?? '').join(' ').split('\n')[0]}`);
            } else if (method === 'Network.responseReceived' && params.response.status >= 400 && !/\/(__blank__|favicon\.ico)$/.test(params.response.url)) {
                errors.push(`${params.response.status} ${new URL(params.response.url).pathname}`);
            } else if (method === 'Page.loadEventFired') {
                loaded = true;
            }
        });
        for (const [method, params] of [
            ['Page.enable', {}], ['Runtime.enable', {}], ['Network.enable', {}], ['Network.setCacheDisabled', { cacheDisabled: true }],
            ['Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] }],
            ['Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: true }],
            ['Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }],
            ['Emulation.setFocusEmulationEnabled', { enabled: true }]
        ]) await chrome.cdp(method, params, sessionId);

        // 開始を押して、保存を読む
        await open('');
        const plain = await measureTitle(['start']);
        await resize(size);
        if (!await waitFor(() => evaluate(clickExpr(config.selectors.start, '開始|スタート|はじめる|始める')), 5000)) return done('skip', '開始のボタンが見つからない');
        let save = await waitFor(async () => findSave(await evaluate(STORAGE_EXPR)), hook ? 3000 : 6000);
        // 最初の1手まで保存を書かないゲームは、1手残しまで進めてから読む
        if (!save && hook) {
            await evaluate(hookExpr(1));
            save = await waitFor(async () => findSave(await evaluate(STORAGE_EXPR)), 3000);
        }
        if (!save) return errors.length > 0 ? done('fail', errors.join(' / ')) : done('skip', '開始の直後に「続きから」の保存がない');
        // 保存があるときのタイトル画面（開き直した直後）
        await open('__blank__');
        await open('');
        if (!await evaluate(`${JSON.stringify(RESUME)}.some((s) => document.querySelector(s)) || document.body.textContent.includes('続きから')`)) {
            title = { status: 'skip', reason: 'タイトルに「続きから」がない' };
        } else {
            const saved = await measureTitle(['resume', 'start']);
            title = judgeTitle(saved.map((snapshot, i) => ({ saved: snapshot, plain: plain[i] })));
            if (out) {
                const { data } = await chrome.cdp('Page.captureScreenshot', { format: 'png' }, sessionId);
                title.shot = `title-${game}.png`;
                writeFileSync(join(out, title.shot), Buffer.from(data, 'base64'));
            }
        }
        await resize(size);
        const key = JSON.stringify(save.key);
        const read = () => evaluate(`localStorage.getItem(${key})`);
        const resultShown = () => evaluate(visibleExpr([config.hints.result, ...RESULT].filter(Boolean)));
        // 保存が残っていても終局とみなせるのは、終わったときにだけ出るものだけ（局の区切りの窓は含めない）
        const finalShown = () => evaluate(visibleExpr([config.hints.result, ...FINAL].filter(Boolean)));
        let clicks = 0;
        // .banner-next：タップで先へ進む区切りの表示
        const clickNext = async () => {
            if (clicks >= NEXT_CLICKS) return false;
            await sleep(RESULT_GUARD_MS); // 結果の窓は、開いた直後の押しを受け付けない（packages/pwa・#308）
            if (!await evaluate(clickExpr(['.banner-next'], NEXT_TEXT))) return false;
            clicks++;
            return true;
        };

        let current = save.data;
        let over = false;
        if (solo) {
            const { inputs, error } = await simulate(game, save.data, null, 'end-check-solo');
            const { data, input, reason } = error ? { reason: `node で解き終えられない：${error}` } : buildSoloSave(save.data.setup, inputs);
            if (!data) return done('skip', reason);
            await open('__blank__');
            await evaluate(`localStorage.setItem(${key}, ${JSON.stringify(JSON.stringify(data))})`);
            await open('');
            if (!await waitFor(() => evaluate(clickExpr(RESUME, '続きから')), 5000)) {
                return errors.length > 0 ? done('fail', errors.join(' / ')) : done('skip', '「続きから」のボタンが出ない');
            }
            // 画面が保存の局面になってから、最後の入力を入れる（window.__app は puzzle-kit の main.js が出す、確かめるための口）
            if (!await waitFor(() => evaluate(`window.__app?.play?.session?.commands?.length === ${data.commands.length}`), 5000)) {
                return errors.length > 0 ? done('fail', errors.join(' / ')) : done('skip', '保存の局面から始まらない');
            }
            await evaluate(`window.__app.onInput(${JSON.stringify(input)})`);
            over = Boolean(await waitFor(async () => await read() === null || await finalShown(), 5000));
        }
        if (hook) {
            // 保存を画面に入れて「続きから」で開く
            const resume = async (data) => {
                await open('__blank__');
                if (data) await evaluate(`localStorage.setItem(${key}, ${JSON.stringify(JSON.stringify(data))})`);
                await open('');
                return waitFor(() => evaluate(clickExpr(RESUME, '続きから')), 5000);
            };
            const finished = async () => [null, 'null'].includes(await read()) || await finalShown();
            const noResume = () => (errors.length > 0 ? done('fail', errors.join(' / ')) : done('skip', '「続きから」のボタンが出ない'));
            if (save.data.commands.length === 0) {
                const { patch, error } = await simulate(game, save.data, null, 'end-check-deal');
                if (error) return done('skip', `node で解ける配りが見つからない：${error}`);
                if (!await resume({ ...save.data, ...patch })) return noResume();
                await evaluate(hookExpr(1));
            }
            over = await finished();
            if (!over) {
                if (!await resume()) return noResume();
                await evaluate(hookExpr(0));
                over = Boolean(await waitFor(finished, 5000));
            }
        }
        for (let round = 0; !solo && !hook && round < ROUNDS && !over && errors.length === 0; round++) {
            const { data, reason } = await prepare(game, current, { shortest: round > 0, spectate: Boolean(config.hints.endSpectate) });
            if (!data) return done('skip', reason);
            // ゲームの画面を離れてから書く（開いたままだと、ゲームが上書きする）
            await open('__blank__');
            await evaluate(`localStorage.setItem(${key}, ${JSON.stringify(JSON.stringify(data))})`);
            await open('');
            if (!await waitFor(() => evaluate(clickExpr(RESUME, '続きから')), 5000)) {
                return errors.length > 0 ? done('fail', errors.join(' / ')) : done('skip', '「続きから」のボタンが出ない');
            }
            let last = await read();
            let since = Date.now();
            over = Boolean(await waitFor(async () => {
                const now = await read();
                if (now === null) return 'over';
                if (now !== last) {
                    last = now;
                    since = Date.now();
                    return null;
                }
                if (errors.length > 0) return 'stalled';
                if (Date.now() - since > STALL_MS) {
                    // 人が「次へ」を押すのを待つ画面なら、押して続ける
                    if (!await clickNext()) return 'stalled';
                    since = Date.now();
                }
                return null;
            }, 40000) === 'over') || await finalShown();
            const raw = over ? null : await read();
            if (raw !== null) current = JSON.parse(raw);
        }
        // 結果の前に区切りの画面を挟むゲームは、遊ぶ人と同じく「次へ」で進めてから見る
        let shown = false;
        const until = Date.now() + RESULT_MS;   // 最後の手の動きが長いゲームは、窓が出るまで時間がかかる
        while (over && !shown) {
            shown = Boolean(await waitFor(resultShown, 5000));
            if (!shown && !await clickNext() && (Date.now() >= until || left() <= 500)) break;
        }
        // 結果を出したあとに遅れて出る例外も拾う
        if (over) await sleep(500);
        observed = { over, resultShown: shown, errors: [...new Set(errors)] };
        const verdict = judge(observed);
        if (!over && verdict.status === 'skip') {
            // どこで止まったかを、結果の表から分かるようにする
            const seen = await evaluate(`(() => [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length > 0 && !b.disabled).map((b) => b.textContent.trim()).filter(Boolean).slice(0, 8).join('／'))()`);
            const count = JSON.parse(await read() ?? 'null')?.commands?.length;
            verdict.reason += `（操作の記録 ${count ?? '?'} 件・押せるボタン：${seen || 'なし'}）`;
        }
        if (verdict.status === 'fail' && out) {
            const { data } = await chrome.cdp('Page.captureScreenshot', { format: 'png' }, sessionId);
            writeFileSync(join(out, `${game}.png`), Buffer.from(data, 'base64'));
        }
        return done(verdict.status, verdict.reason);
    } catch (error) {
        return done('fail', [...errors, error.message.split('\n')[0]].join(' / '));
    } finally {
        if (sessionId) chrome.listeners.delete(sessionId);
        await chrome.cdp('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
    }
}

function collectResults(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return collectResults(path);
        if (entry.name !== 'results.json') return [];
        // 画像の場所は、results.json のあるフォルダから
        return JSON.parse(readFileSync(path, 'utf8')).results.map((r) => ({ ...r, dir }));
    });
}

// 保存ありのタイトルの一覧（titles.html）を dir に書く
function writeTitleSheet(dir, results) {
    const rows = results.filter((r) => r.title?.shot).map((r) => ({ game: r.game, ...r.title, src: relative(dir, join(r.dir, r.title.shot)) }));
    writeFileSync(join(dir, 'titles.html'), titleSheet(rows));
}

async function main() {
    const argv = process.argv.slice(2);
    const strict = argv.includes('--strict');
    const options = parseArgs(argv.filter((a) => a !== '--strict'));
    const exitCode = (results) => (strict && (summarize(results).fail > 0 || results.some((r) => r.title?.status === 'fail')) ? 1 : 0);
    if (options.report) {
        const results = collectResults(options.report);
        console.log(formatMarkdown(results));
        writeTitleSheet(options.report, results);
        process.exitCode = exitCode(results);
        return;
    }
    const all = listGames(gamesDir);
    const unknown = options.games.filter((game) => !all.includes(game));
    if (unknown.length > 0) throw new Error(`ゲームがありません: ${unknown.join(', ')}`);
    const games = shardGames(options.games.length > 0 ? options.games : all, options.shard);
    const out = resolve(options.out ?? mkdtempSync(join(tmpdir(), 'asobiba-end-check-')));
    mkdirSync(out, { recursive: true });
    const site = options.site ? resolve(options.site) : null;

    const server = await startStaticServer((pathname) => resolveFile(pathname, site));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    let chrome = null;
    const results = [];
    try {
        chrome = await startChrome();
        let next = 0;
        const worker = async () => {
            while (next < games.length) {
                const result = await checkGame(chrome, baseUrl, games[next++], { out });
                results.push(result);
                console.log(`${{ ok: 'OK    ', fail: 'NG    ', skip: '対象外' }[result.status]} ${result.game} ${(result.ms / 1000).toFixed(1)}s${result.reason ? `：${result.reason}` : ''}`);
                // GitHub の画面の目立つ所にも出す（ジョブは失敗にしない）
                if (result.title.status === 'fail') console.log(`NG    ${result.game} 保存ありのタイトル：${result.title.reason}`);
                if (result.title.status === 'fail' && process.env.GITHUB_ACTIONS) console.log(`::warning title=保存ありのタイトル ${result.game}::${result.title.reason.replace(/\s+/g, ' ')}`);
                if (result.status === 'fail' && process.env.GITHUB_ACTIONS) console.log(`::warning title=終局の画面 ${result.game}::${result.reason.replace(/\s+/g, ' ')}`);
            }
        };
        await Promise.all(Array.from({ length: Math.min(options.jobs, games.length) }, worker));
    } finally {
        await chrome?.close();
        server.closeAllConnections();
        await new Promise((r) => server.close(r));
    }
    writeFileSync(join(out, 'results.json'), `${JSON.stringify({ results }, null, 2)}\n`);
    writeFileSync(join(out, 'results.md'), `${formatMarkdown(results)}\n`);
    writeTitleSheet(out, results.map((r) => ({ ...r, dir: out })));
    const s = summarize(results);
    console.log(`\n${s.total} 本：OK ${s.ok}・NG ${s.fail}・対象外 ${s.skip}\n結果：${join(out, 'results.md')}`);
    process.exitCode = exitCode(results);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main().catch((error) => {
        console.error(error.message);
        process.exitCode = 2;
    }).finally(() => process.exit());
}
