// 対局の途中（記録の 50%・90% のあたり）と終局の画面を撮り、はみ出しと文字の重なりを測る（ヘッドレス Chrome）
// 記録の作り方と保存の開き方は scripts/end-check.mjs と同じ。対局の進行役がある（CPU だけで打てる）ゲームが対象
// 使い方:
//   node scripts/play-shots.mjs chess go --out shots              games/ から直接配る
//   node scripts/play-shots.mjs chess --site _site --out shots    build-site.mjs で集めた _site/ を配る
// 結果は --out のフォルダ（省くと一時フォルダ）の results.md と PNG。知らせるだけなので、問題があっても終了コード0
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { gameConfig, resolveFile, startChrome, settle, call } from './layout-check.mjs';
import { findSave, buildSave, titleSizes } from './end-check-rules.mjs';
import { LEVELS, RESUME, FINAL, RESULT, NEXT_TEXT, STORAGE_EXPR, simulate, prepare, visibleExpr, clickExpr } from './end-check.mjs';
import { RATIOS, parseShotArgs, chooseStop, describeProblems, formatShots } from './play-shots-rules.mjs';
import { listGames, publicDirOf } from './lib/games.mjs';
import { startStaticServer } from './lib/static-server.mjs';

const gamesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'games');

const SEED = 20260101;
const GAME_TIMEOUT = 180000;  // 1本の上限
const STILL_MS = 3000;        // 記録がこれだけ変わらなければ、止まったとみなす
const ROUNDS = 5;             // 終局まで進まないときに、切り直す回数の上限
const NEXT_CLICKS = 6;
const GUARD_MS = 450;         // 結果の窓は、開いた直後の押しを受け付けない

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- ページの中で動かす関数（toString して送る。外の変数は使えない）

// 読み込む前に入れる：乱数の種を固定する
function seedRandom(seed) {
    let state = seed >>> 0;
    const next = () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    Math.random = next;
    if (globalThis.crypto?.getRandomValues) {
        globalThis.crypto.getRandomValues = (array) => {
            const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
            for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(next() * 256);
            return array;
        };
    }
}

// 開いている窓を閉じるボタンを押す。手を進めるボタンは押さない。窓がなければ 'none'、押せれば 'closed'、閉じるボタンがなければ 'stuck'
function closeDialog() {
    const dialogs = [...document.querySelectorAll('dialog[open], [role="dialog"], [id$="overlay"], #overlay-result, #result')]
        .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && Number(getComputedStyle(el).opacity) !== 0);
    if (dialogs.length === 0) return 'none';
    for (const dialog of dialogs.reverse()) {
        const button = [...dialog.querySelectorAll('button')].find((b) => {
            const text = `${b.textContent.trim()} ${b.getAttribute('aria-label') ?? ''}`.trim();
            return b.getClientRects().length > 0 && !b.disabled && !/もう一度|新し|タイトル|やめる/.test(text)
                && (/閉じる|盤を見る|盤面を見る|^[×✕✖]/.test(text) || /(^|[-_ ])close($|[-_ ])/.test(`${b.id} ${b.className}`));
        });
        if (button) {
            button.click();
            return 'closed';
        }
    }
    return 'stuck';
}

// 横の幅、画面の外に出たボタン、重なる文字を測る。モーダルの窓が開いていれば、その中だけを見る
function measureScreen({ width, height }) {
    const modal = [...document.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).at(-1);
    const scope = modal ?? document.body;
    const visible = (el) => {
        for (let n = el; n; n = n.parentElement) {
            const style = getComputedStyle(n);
            if (style.display === 'none' || Number(style.opacity) === 0) return false;
        }
        return getComputedStyle(el).visibility !== 'hidden';
    };
    const short = (text) => text.trim().replace(/\s+/g, ' ').slice(0, 12);
    const inScroller = (el, axis) => {
        for (let n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
            const value = getComputedStyle(n)[axis === 'x' ? 'overflowX' : 'overflowY'];
            if (['auto', 'scroll'].includes(value) && (axis === 'x' ? n.scrollWidth > n.clientWidth + 1 : n.scrollHeight > n.clientHeight + 1)) return true;
        }
        return false;
    };
    const buttons = [];
    for (const el of scope.querySelectorAll('button, a[href], [role="button"], input, select')) {
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2 || !visible(el)) continue;
        const axis = r.left < -1 || r.right > width + 1 ? 'x' : r.top < -1 || r.bottom > height + 1 ? 'y' : null;
        if (axis && !inScroller(el, axis)) buttons.push({ axis, label: short(el.textContent || el.getAttribute('aria-label') || '') || el.id || el.tagName.toLowerCase() });
    }

    const boxes = [];
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node && boxes.length < 600; node = walker.nextNode()) {
        const el = node.parentElement;
        if (!node.textContent.trim() || !el || !visible(el)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
            let { left, top, right, bottom } = rect;
            // 切り取る親があれば、見えている部分だけにする
            for (let n = el; n && n !== document.body; n = n.parentElement) {
                const style = getComputedStyle(n);
                if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
                const clip = n.getBoundingClientRect();
                left = Math.max(left, clip.left);
                top = Math.max(top, clip.top);
                right = Math.min(right, clip.right);
                bottom = Math.min(bottom, clip.bottom);
            }
            if (right - left >= 2 && bottom - top >= 4 && right > 0 && bottom > 0 && left < width && top < height) boxes.push({ el, text: short(node.textContent), left, top, right, bottom });
        }
    }
    // 上の文字との間に背景のある要素があれば、下の文字は隠れているだけ（重ねた札など）
    const hidden = (upper, lower) => {
        for (let n = upper; n && !n.contains(lower); n = n.parentElement) {
            const style = getComputedStyle(n);
            if (style.backgroundImage !== 'none' || !/^(transparent|rgba\(.*, 0\))$/.test(style.backgroundColor)) return true;
        }
        return false;
    };
    const texts = new Map();
    for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i];
            const b = boxes[j];
            if (a.el === b.el) continue;
            const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (x <= 2 || y <= 0.35 * Math.min(a.bottom - a.top, b.bottom - b.top)) continue;
            const hit = document.elementFromPoint(Math.max(a.left, b.left) + x / 2, Math.max(a.top, b.top) + y / 2);
            const [upper, lower] = hit && a.el.contains(hit) ? [a, b] : [b, a];
            if (!hidden(upper.el, lower.el)) texts.set(`${a.text}/${b.text}`, [a.text, b.text]);
        }
    }
    return { scrollWidth: document.documentElement.scrollWidth, buttons, texts: [...texts.values()] };
}

// ---- 1つのゲーム

async function shootGame(chrome, baseUrl, game, out) {
    const rows = [];
    const add = (scene, note, extra = {}) => rows.push({ game, scene, note, ...extra });
    const has = (file) => existsSync(join(publicDirOf(gamesDir, game), 'js', file));
    const config = gameConfig(game);
    if (!has('game-controller.js')) return [{ game, scene: '-', note: '撮れない：対局の進行役（js/game-controller.js）がない' }];
    if (config.noStart) return [{ game, scene: '-', note: '撮れない：開始のボタンがない（layoutCheck.start が null）' }];

    const size = titleSizes(config.primary)[1];
    const started = Date.now();
    const errors = [];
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
    const open = async (path) => {
        loaded = false;
        await chrome.cdp('Page.navigate', { url: `${baseUrl}/${game}/${path}` }, sessionId);
        if (!await waitFor(() => loaded, 15000)) throw new Error('読み込みが終わらない（15 秒）');
    };
    const takeErrors = () => [...new Set(errors.splice(0))];
    const shoot = async (scene, name, note) => {
        await evaluate(call(settle, 3000));
        const measured = await evaluate(call(measureScreen, size));
        const { data } = await chrome.cdp('Page.captureScreenshot', { format: 'png' }, sessionId);
        const image = `${game}-${name}.png`;
        writeFileSync(join(out, image), Buffer.from(data, 'base64'));
        add(scene, note, { image, problems: [...describeProblems(measured, size), ...takeErrors()] });
    };
    // 開いたまま撮り、窓が閉じられるなら、閉じた盤も撮る
    const shootBoth = async (scene, name, note) => {
        await shoot(scene, name, note);
        await sleep(GUARD_MS);
        const closed = await evaluate(call(closeDialog));
        if (closed === 'closed') await shoot(`${scene}（窓を閉じた盤）`, `${name}-board`, '');
        else if (closed === 'stuck') add(scene, '窓を閉じるボタンがないので、閉じた盤は撮らない');
    };
    try {
        const { targetId } = await chrome.cdp('Target.createTarget', { url: 'about:blank', browserContextId });
        ({ sessionId } = await chrome.cdp('Target.attachToTarget', { targetId, flatten: true }));
        chrome.listeners.set(sessionId, (method, params) => {
            if (method === 'Runtime.exceptionThrown') {
                const d = params.exceptionDetails;
                errors.push(`例外：${(d.exception?.description ?? d.text ?? '').split('\n')[0]}`);
            } else if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
                errors.push(`console.error：${params.args.map((a) => a.value ?? a.description ?? '').join(' ').split('\n')[0]}`);
            } else if (method === 'Page.loadEventFired') {
                loaded = true;
            }
        });
        for (const [method, params] of [
            ['Page.enable', {}], ['Runtime.enable', {}], ['Network.enable', {}], ['Network.setCacheDisabled', { cacheDisabled: true }],
            ['Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] }],
            ['Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 2, mobile: true }],
            ['Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }],
            ['Emulation.setFocusEmulationEnabled', { enabled: true }],
            ['Page.addScriptToEvaluateOnNewDocument', { source: `(${seedRandom.toString()})(${SEED})` }]
        ]) await chrome.cdp(method, params, sessionId);

        // 開始を押して、保存を読む
        await open('');
        await evaluate(call(settle, 4000));
        if (!await waitFor(() => evaluate(clickExpr(config.selectors.start, '開始|スタート|はじめる|始める')), 5000)) {
            add('-', '撮れない：開始のボタンが見つからない');
            return rows;
        }
        const save = await waitFor(async () => findSave(await evaluate(STORAGE_EXPR)), 6000);
        if (!save) {
            add('-', '撮れない：開始の直後に「続きから」の保存がない', { problems: takeErrors() });
            return rows;
        }
        const key = JSON.stringify(save.key);
        const read = () => evaluate(`localStorage.getItem(${key})`);
        const count = async () => JSON.parse(await read() ?? 'null')?.commands?.length ?? null;
        const resume = async (data) => {
            // ゲームの画面を離れてから書く（開いたままだと、ゲームが上書きする）
            await open('__blank__');
            await evaluate(`localStorage.setItem(${key}, ${JSON.stringify(JSON.stringify(data))})`);
            errors.length = 0;
            await open('');
            return waitFor(() => evaluate(clickExpr(RESUME, '続きから')), 5000);
        };
        // 記録が変わらなくなるまで待つ
        const waitStill = async () => {
            let last = await read();
            let since = Date.now();
            await waitFor(async () => {
                const now = await read();
                if (now !== last) {
                    last = now;
                    since = Date.now();
                }
                return Date.now() - since > STILL_MS;
            }, 30000);
        };

        // ---- 途中の画面
        if (config.hints.endSpectate) {
            add('途中', '撮れない：人の席を作ると記録を再現できない（layoutCheck.endSpectate）');
        } else {
            let record = null;
            let reason = '';
            for (const level of LEVELS) {
                const { commands, error } = await simulate(game, save.data, level);
                if (!error) {
                    record = { commands, level };
                    break;
                }
                reason = error;
            }
            if (!record) add('途中', `撮れない：node で終局まで進められない：${reason}`);
            for (const ratio of record ? RATIOS : []) {
                const scene = `${ratio * 100}%`;
                try {
                    const plan = chooseStop(record.commands, save.data.players, ratio);
                    if (plan.reason) {
                        add(scene, `撮れない：${plan.reason}`);
                        continue;
                    }
                    if (!await resume(buildSave(save.data, record.commands, plan, record.level))) {
                        add(scene, '撮れない：「続きから」のボタンが出ない', { problems: takeErrors() });
                        continue;
                    }
                    await waitStill();
                    const now = await count();
                    const note = now === plan.cut ? `${plan.cut}/${record.commands.length} 手` : `${plan.cut}/${record.commands.length} 手で切ったが、開いたあとの記録は ${now ?? 'なし'}`;
                    await shootBoth(scene, String(ratio * 100), note);
                } catch (error) {
                    add(scene, `撮れない：${error.message.split('\n')[0]}`, { problems: takeErrors() });
                }
            }
        }

        // ---- 終局の画面
        const resultShown = () => evaluate(visibleExpr([config.hints.result, ...RESULT].filter(Boolean)));
        const finalShown = () => evaluate(visibleExpr([config.hints.result, ...FINAL].filter(Boolean)));
        let clicks = 0;
        const clickNext = async () => {
            if (clicks >= NEXT_CLICKS) return false;
            await sleep(GUARD_MS);
            if (!await evaluate(clickExpr(['.banner-next'], NEXT_TEXT))) return false;
            clicks++;
            return true;
        };
        let current = save.data;
        let over = false;
        for (let round = 0; round < ROUNDS && !over; round++) {
            const { data, reason } = await prepare(game, current, { shortest: round > 0, spectate: Boolean(config.hints.endSpectate) });
            if (!data) {
                add('結果', `撮れない：${reason}`);
                return rows;
            }
            if (!await resume(data)) {
                add('結果', '撮れない：「続きから」のボタンが出ない', { problems: takeErrors() });
                return rows;
            }
            let last = await read();
            let since = Date.now();
            over = await waitFor(async () => {
                const now = await read();
                if (now === null) return 'over';
                if (now !== last) {
                    last = now;
                    since = Date.now();
                } else if (Date.now() - since > STILL_MS * 2) {
                    if (!await clickNext()) return 'stalled';
                    since = Date.now();
                }
                return null;
            }, 40000) === 'over' || await finalShown();
            const raw = over ? null : await read();
            if (raw !== null) current = JSON.parse(raw);
        }
        let shown = false;
        while (over && !shown) {
            shown = Boolean(await waitFor(resultShown, 5000));
            if (!shown && !await clickNext()) break;
        }
        if (!over) await shoot('結果', 'result', '終局まで進まなかったので、止まった画面');
        else await shootBoth('結果', 'result', shown ? '' : '終局したのに、結果の窓も表示も見えない');
    } catch (error) {
        add('-', `撮れない：${error.message.split('\n')[0]}`, { problems: takeErrors() });
    } finally {
        if (sessionId) chrome.listeners.delete(sessionId);
        await chrome.cdp('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
    }
    return rows;
}

async function main() {
    const options = parseShotArgs(process.argv.slice(2), listGames(gamesDir));
    const out = resolve(options.out ?? mkdtempSync(join(tmpdir(), 'asobiba-play-shots-')));
    mkdirSync(out, { recursive: true });
    const site = options.site ? resolve(options.site) : null;
    const server = await startStaticServer((pathname) => resolveFile(pathname, site));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const rows = [];
    const write = () => writeFileSync(join(out, 'results.md'), `${formatShots(rows)}\n`);
    let chrome = null;
    try {
        chrome = await startChrome();
        for (const game of options.games) {
            try {
                rows.push(...await shootGame(chrome, baseUrl, game, out));
            } catch (error) {
                rows.push({ game, scene: '-', note: `撮れない：${error.message.split('\n')[0]}` });
            }
            write();   // 時間切れで打ち切られても、撮れた分の表が残るように
            console.log(`${game} 完了`);
        }
    } finally {
        await chrome?.close();
        server.closeAllConnections();
        await new Promise((r) => server.close(r));
    }
    write();
    console.log(`\n${formatShots(rows)}\n\n結果：${join(out, 'results.md')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main().catch((error) => {
        console.error(error.message);
        process.exitCode = 2;
    }).finally(() => process.exit());
}
