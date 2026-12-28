// 画面の検査の任意の指定（手で流すときだけ）。layout-check.mjs が --turn・--text・--zoom のときに呼ぶ
//   node scripts/layout-check.mjs --turn …       途中まで遊んだ画面を横（横のゲームは縦）に変えて測り、戻して測る
//   node scripts/layout-check.mjs --text 1.3 …   字だけを 1.3 倍にする（px の字も）。画面の幅は変わらない。
//                                                Android の Firefox やアプリ内ブラウザ（WebView）の文字の大きさに近い。
//                                                canvas と svg の中の字、::before・::after に px で指定した字は大きくならない
//   node scripts/layout-check.mjs --zoom 1.3 …   画面全体を 1.3 倍にする（CSS の画面の幅が 1/1.3 になる）。
//                                                iPhone の Safari の「ぁあ」や Android の Chrome の拡大と同じ
// - ルートの font-size や Page.setFontSizes は使わない（rem の字にしか効かず、ゲームの字はほとんど px のため）
// - 途中の画面は、対局の進行役があるゲームだけ（CPU に打たせた記録の半分を「続きから」で開く）。ほかは始めた直後の画面
// - 判定は layout-check-stress-rules.mjs。結果は stress.json・results.md と、問題が増えた画面の PNG
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { gameConfig, resolveFile, startChrome, settle, collectSnapshot, installProbe, markedCenter, call } from './layout-check.mjs';
import { SIZES, phoneSize, isInfoOnly, shardGames, evaluateTitle, evaluatePlay } from './layout-check-rules.mjs';
import { screenProblems, newProblems, boardProblems, variantLabel, formatStress, rankGames } from './layout-check-stress-rules.mjs';
import { findSave, buildSave } from './end-check-rules.mjs';
import { LEVELS, RESUME, STORAGE_EXPR, simulate, clickExpr } from './end-check.mjs';
import { chooseStop } from './play-shots-rules.mjs';
import { listGames, publicDirOf } from './lib/games.mjs';
import { startStaticServer } from './lib/static-server.mjs';

const gamesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'games');
const GAME_TIMEOUT = 150000;  // 1本・1つの指定の上限
const STILL_MS = 2000;        // 記録がこれだけ変わらなければ、人の番で止まったとみなす

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- ページの中で動かす関数（toString して送る。外の変数は使えない）

// 見えている字の大きさと行の高さを factor 倍にする。呼ぶたびに前の分を戻してから掛けるので、重ねて大きくならない（1 で元に戻す）
function scaleText(factor) {
    for (const { el, saved } of window.__scaled ?? []) {
        for (const [name, value, priority] of saved) {
            if (value) el.style.setProperty(name, value, priority);
            else el.style.removeProperty(name);
        }
    }
    window.__scaled = [];
    if (factor !== 1) {
        const elements = [document.documentElement, ...document.querySelectorAll('body, body *')].filter((el) => el instanceof HTMLElement);
        // 先に全部の値を読んでから書く（親を変えると、子の値が変わる）
        const values = elements.map((el) => {
            const style = getComputedStyle(el);
            return { el, size: parseFloat(style.fontSize), line: parseFloat(style.lineHeight) };
        });
        for (const { el, size, line } of values) {
            window.__scaled.push({ el, saved: ['font-size', 'line-height'].map((name) => [name, el.style.getPropertyValue(name), el.style.getPropertyPriority(name)]) });
            el.style.setProperty('font-size', `${size * factor}px`, 'important');
            if (Number.isFinite(line)) el.style.setProperty('line-height', `${line * factor}px`, 'important');
        }
    }
    window.dispatchEvent(new Event('resize'));
    return true;
}

// 押す要素・字・盤を測る。モーダルの窓が開いていれば、その中だけを見る（テストのために export する）
export function measureStress({ width, height }) {
    const modal = [...document.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).at(-1);
    const scope = modal ?? document.body;
    const visible = (el) => {
        // 閉じた details の中は、位置は取れても見えず押せない
        if (el.checkVisibility && !el.checkVisibility()) return false;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1 || getComputedStyle(el).visibility === 'hidden') return false;
        for (let n = el; n; n = n.parentElement) {
            const style = getComputedStyle(n);
            if (style.display === 'none' || Number(style.opacity) === 0) return false;
        }
        return true;
    };
    const label = (el) => (el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}${el.classList.length ? `.${el.classList[0]}` : ''}`);
    const short = (text) => text.trim().replace(/\s+/g, ' ').slice(0, 12);
    const page = (n) => n === document.body || n === document.documentElement;
    const scrolls = (n, axis) => {
        const key = axis === 'x' ? 'overflowX' : 'overflowY';
        if (page(n)) return ![getComputedStyle(document.documentElement)[key], getComputedStyle(document.body)[key]].some((v) => v === 'hidden' || v === 'clip');
        return ['auto', 'scroll'].includes(getComputedStyle(n)[key]);
    };
    const inScroller = (el, axis) => {
        for (let n = el.parentElement; n && !page(n); n = n.parentElement) {
            if (scrolls(n, axis) && (axis === 'x' ? n.scrollWidth > n.clientWidth + 1 : n.scrollHeight > n.clientHeight + 1)) return true;
        }
        return false;
    };

    // 送れる欄（縦・横）の外に真ん中がある要素は、欄を送って見える位置にしてから、真ん中にあるものを調べ、位置を戻す。
    // 送る必要がない・送っても画面の外なら undefined（元の判定のままにする）。覆われていなければ null、覆われていれば相手の名前
    const coveredAfterScroll = (el) => {
        const moved = [];
        const axes = [['x', 'left', 'right', 'scrollLeft', 'scrollWidth', 'clientWidth'], ['y', 'top', 'bottom', 'scrollTop', 'scrollHeight', 'clientHeight']];
        for (let n = el.parentElement; n && !page(n); n = n.parentElement) {
            for (const [axis, start, end, position, full, shown] of axes) {
                if (!scrolls(n, axis) || n[full] <= n[shown] + 1) continue;
                const rect = el.getBoundingClientRect();
                const box = n.getBoundingClientRect();
                const center = (rect[start] + rect[end]) / 2;
                if (center >= box[start] && center <= box[end]) continue;
                moved.push([n, start, n[position]]);
                n.scrollTo({ [start]: n[position] + center - (box[start] + box[end]) / 2, behavior: 'instant' });
            }
        }
        if (moved.length === 0) return undefined;
        const rect = el.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        const hit = x >= 0 && y >= 0 && x <= width && y <= height ? document.elementFromPoint(x, y) : null;
        const result = !hit ? undefined : el.contains(hit) || hit.contains(el) ? null : label(hit);
        for (const [n, start, value] of moved.reverse()) n.scrollTo({ [start]: value, behavior: 'instant' });
        return result;
    };

    // 送れる欄・切り取る欄の中で、今見えている部分の箱。全部が欄の外なら null。
    // 欄の外に送られた要素の真ん中がすき間（親の欄）にあると top では除けないので、重なりはこの箱で比べる
    const visibleRect = (el) => {
        let { left, top, right, bottom } = el.getBoundingClientRect();
        let position = getComputedStyle(el).position;
        for (let n = el.parentElement; n && !page(n) && position !== 'fixed'; n = n.parentElement) {
            const style = getComputedStyle(n);
            // absolute の要素は、基準になる親より内側の欄では切り取られない
            if (position === 'absolute' && style.position === 'static' && style.transform === 'none') continue;
            position = style.position;
            const box = n.getBoundingClientRect();
            if (style.overflowX !== 'visible') { left = Math.max(left, box.left); right = Math.min(right, box.right); }
            if (style.overflowY !== 'visible') { top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom); }
        }
        return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
    };

    // ---- 押す要素（画面の中に出してから、真ん中が覆われていないかを見て、位置を戻す）
    const elements = [...scope.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"]')]
        .filter((el) => visible(el) && !el.disabled && getComputedStyle(el).pointerEvents !== 'none');
    const controls = elements.map((el) => {
        const rect = el.getBoundingClientRect();
        const outX = rect.left < -1 || rect.right > width + 1;
        const outY = rect.top < -1 || rect.bottom > height + 1;
        const reachable = (!outX || inScroller(el, 'x') || (scrolls(document.body, 'x') && rect.left >= -1))
            && (!outY || inScroller(el, 'y') || (scrolls(document.body, 'y') && rect.top + window.scrollY >= -1 && getComputedStyle(el).position !== 'fixed'));
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        const hit = x >= 0 && y >= 0 && x <= width && y <= height ? document.elementFromPoint(x, y) : null;
        const top = !hit || el.contains(hit) || hit.contains(el);
        // top は今の位置での判定（重なりを調べる相手を選ぶのに使う）。covered は、欄を送れば押せるなら付けない
        const after = top ? undefined : coveredAfterScroll(el);
        return {
            label: label(el),
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
            shownRect: visibleRect(el), reachable, top, covered: top ? null : after !== undefined ? after : label(hit),
            related: elements.flatMap((other, i) => (other !== el && (other.contains(el) || el.contains(other)) ? [i] : []))
        };
    });

    // ---- 字
    const ids = new Map();
    const idOf = (el) => {
        if (!ids.has(el)) ids.set(el, ids.size);
        return ids.get(el);
    };
    const rects = [];
    const clipped = new Map();
    const spilled = new Map();
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node && rects.length < 600; node = walker.nextNode()) {
        const el = node.parentElement;
        if (!node.textContent.trim() || !el || el.closest('svg') || !visible(el) || el.clientWidth === 1) continue;
        let block = el;
        while (block.parentElement && /^(inline|contents)$/.test(getComputedStyle(block).display)) block = block.parentElement;
        const path = [];
        for (let n = el; n; n = n.parentElement) path.push(idOf(n));
        const style = getComputedStyle(block);
        const hidden = (v) => v === 'hidden' || v === 'clip';
        if ((hidden(style.overflowX) && block.scrollWidth - block.clientWidth >= 2) || (hidden(style.overflowY) && block.scrollHeight - block.clientHeight >= 4)) {
            clipped.set(block, { label: label(block), text: short(block.textContent), ellipsis: style.textOverflow === 'ellipsis' });
        }
        const button = el.closest('button, [role="button"]');
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) {
            let { left, top, right, bottom } = r;
            if (button) {
                const frame = button.getBoundingClientRect();
                const trim = r.height * 0.12;
                if (left < frame.left - 3 || right > frame.right + 3 || top + trim < frame.top - 3 || bottom - trim > frame.bottom + 3) spilled.set(button, { label: label(button), text: short(node.textContent) });
            }
            // 切り取る親があれば、見えている部分だけにする
            for (let n = el; n && !page(n); n = n.parentElement) {
                const s = getComputedStyle(n);
                if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
                const clip = n.getBoundingClientRect();
                if ((hidden(s.overflowX) && (r.left < clip.left - 2 || r.right > clip.right + 2))) clipped.set(n, { label: label(n), text: short(node.textContent), ellipsis: s.textOverflow === 'ellipsis' });
                left = Math.max(left, clip.left);
                top = Math.max(top, clip.top);
                right = Math.min(right, clip.right);
                bottom = Math.min(bottom, clip.bottom);
            }
            if (right - left <= 0 || bottom - top <= 0 || right <= 0 || bottom <= 0 || left >= width || top >= height) continue;
            const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
            const shown = Boolean(hit) && (el.contains(hit) || hit.contains(el));
            rects.push({ el: idOf(el), path, block: idOf(block), label: label(el), text: short(node.textContent), left, top, right, bottom, shown });
        }
    }

    // ---- 盤：#board、なければいちばん大きい canvas・svg・名前に board を含む要素。同じ画面の間は、前に選んだ要素を測り続ける
    const area = (el) => el.getBoundingClientRect().width * el.getBoundingClientRect().height;
    let board = window.__board?.isConnected ? window.__board : null;
    if (!board) {
        board = [...document.querySelectorAll('#board')].find(visible)
            ?? [...scope.querySelectorAll('canvas, svg, [class*="board"], [id*="board"]')].filter((el) => visible(el) && area(el) > 10000).sort((a, b) => area(b) - area(a))[0] ?? null;
        window.__board = board;
    }
    let measured = null;
    if (board) {
        const r = board.getBoundingClientRect();
        const shown = visible(board);
        measured = { width: shown ? r.width : 0, height: shown ? r.height : 0, cut: shown && (r.left < -1 || r.right > width + 1) && !inScroller(board, 'x') };
    }
    return { controls, rects, clipped: [...clipped.values()], spilled: [...spilled.values()], board: measured };
}

// ---- 指定ごとの、画面の変え方

const metrics = (width, height, scale = 2) => ({
    width, height, deviceScaleFactor: scale, mobile: true,
    screenOrientation: width > height ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 }
});

function variantsOf(options, config) {
    const baseName = phoneSize(config.primary);
    const base = SIZES[baseName];
    const list = [];
    if (options.turn) {
        const name = baseName === 'portrait' ? 'landscape' : 'portrait';
        list.push({ id: 'turn', base, size: SIZES[name], info: isInfoOnly(name, config.orientation), scene: baseName === 'portrait' ? '横にした' : '縦にした' });
    }
    if (options.text) list.push({ id: 'text', factor: options.text, base, size: base, scene: '大きくした' });
    if (options.zoom) list.push({ id: 'zoom', factor: options.zoom, base, size: { width: Math.round(base.width / options.zoom), height: Math.round(base.height / options.zoom) }, scene: '拡大した' });
    return list;
}

// ---- 1つのゲーム・指定

async function checkVariant(chrome, baseUrl, config, variant, { out, records }) {
    const started = Date.now();
    const scenes = [];
    const notes = [];
    const errors = [];
    const result = (error) => ({ game: config.game, variant: variantLabel(variant), note: notes.join('・'), error, scenes, ms: Date.now() - started });
    const { browserContextId } = await chrome.cdp('Target.createBrowserContext', { disposeOnDetach: true });
    let sessionId = null;
    let loaded = false;
    const left = () => Math.max(500, started + GAME_TIMEOUT - Date.now());
    const send = (method, params = {}) => chrome.cdp(method, params, sessionId);
    const evaluate = async (expression) => {
        const value = await Promise.race([
            send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }),
            sleep(left()).then(() => { throw new Error(`時間切れ（${GAME_TIMEOUT / 1000} 秒）`); })
        ]);
        if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description ?? value.exceptionDetails.text);
        return value.result.value;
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
        await send('Page.navigate', { url: `${baseUrl}/${config.game}/${path}` });
        if (!await waitFor(() => loaded, 15000)) throw new Error('読み込みが終わらない（15 秒）');
    };

    // 1画面を測る。roles は layout-check と同じ主要な要素
    const measure = async (phase, size) => {
        const roles = phase === 'title' ? ['bgm', 'start', 'help', ...(config.portalOpen ? [] : ['portal'])] : ['portal', 'bgm', 'start'];
        const optional = [...(config.noStart ? ['start'] : []), ...(config.selectors.bgm.length === 0 ? ['bgm'] : [])];
        const viewport = { width: size.width, height: size.height };
        const snapshot = await evaluate(call(collectSnapshot, { ...viewport, selectors: config.selectors, roles, keepStart: phase === 'play', noStartFallback: config.noStart }));
        const issues = phase === 'title' ? evaluateTitle(snapshot, { roles, optional }) : evaluatePlay(snapshot, { bgm: config.selectors.bgm.length > 0 });
        const page = await evaluate(call(measureStress, viewport));
        return { problems: screenProblems(issues, page), board: page.board, viewport };
    };
    const change = async (on) => {
        if (variant.id === 'text') {
            // 大きくしたあとに描き直す画面があるので、落ち着いてから、もう一度掛け直す
            await evaluate(call(scaleText, on ? variant.factor : 1));
            await evaluate(call(settle, 2000));
            if (on) await evaluate(call(scaleText, variant.factor));
        } else {
            const size = on ? variant.size : variant.base;
            await send('Emulation.setDeviceMetricsOverride', metrics(size.width, size.height, on && variant.id === 'zoom' ? 2 * variant.factor : 2));
        }
        await sleep(300);
        await evaluate(call(settle, 3000));
    };
    const shoot = async (name) => {
        const file = `${config.game}-${variant.id}-${name}.png`;
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(out, file), Buffer.from(data, 'base64'));
        return file;
    };
    // 元を測る → 変えて測る → 戻す（向きは、戻したあとも測る）
    const compare = async (phase, phaseLabel) => {
        await evaluate('window.__board = null, true');
        const before = await measure(phase, variant.base);
        const add = async (scene, name, after, { back = false, info = false } = {}) => {
            const found = [...newProblems(after.problems, before.problems), ...(phase === 'play' ? boardProblems(before.board, after.board, after.viewport, { back }) : [])];
            if (errors.length > 0) found.push(...[...new Set(errors.splice(0))].map((text) => ({ weight: 3, key: text, text })));
            if (found.length === 0) return;
            scenes.push({ scene: `${phaseLabel}を${scene}`, problems: info ? found.map((p) => ({ ...p, weight: 0 })) : found, shot: await shoot(`${phase}-${name}`) });
        };
        errors.length = 0;
        await change(true);
        await add(variant.scene, 'changed', await measure(phase, variant.size), { info: variant.info });
        await change(false);
        if (variant.id === 'turn') await add('戻した', 'back', await measure(phase, variant.base), { back: true });
    };

    // 途中の局面を「続きから」で開く。できなければ理由を残し、始めた画面のままにする
    const playHalf = async () => {
        if (!existsSync(join(publicDirOf(gamesDir, config.game), 'js', 'game-controller.js'))) return '進行役がないので、始めた直後の画面';
        if (config.hints.endSpectate) return '途中の局面を作れないので、始めた直後の画面';
        const save = await waitFor(async () => findSave(await evaluate(STORAGE_EXPR)), 5000);
        if (!save) return '「続きから」の保存がないので、始めた直後の画面';
        // 打たせるのは1回だけ（指定を重ねても同じ記録を使う）
        if (!records.has(config.game)) {
            records.set(config.game, (async () => {
                for (const level of LEVELS) {
                    const { commands, error } = await simulate(config.game, save.data, level);
                    if (error) continue;
                    const plan = chooseStop(commands, save.data.players, 0.5);
                    return plan.reason ? null : buildSave(save.data, commands, plan, level);
                }
                return null;
            })());
        }
        const data = await records.get(config.game);
        if (!data) return '途中の局面を作れないので、始めた直後の画面';
        const key = JSON.stringify(save.key);
        // ゲームの画面を離れてから書く（開いたままだと、ゲームが上書きする）
        await open('__blank__');
        await evaluate(`localStorage.setItem(${key}, ${JSON.stringify(JSON.stringify(data))})`);
        errors.length = 0;
        await open('');
        if (!await waitFor(() => evaluate(clickExpr(RESUME, '続きから')), 5000)) throw new Error('途中の局面の「続きから」が出ない');
        let last = null;
        let since = Date.now();
        await waitFor(async () => {
            const now = await evaluate(`localStorage.getItem(${key})`);
            if (now !== last) {
                last = now;
                since = Date.now();
            }
            return Date.now() - since > STILL_MS;
        }, 20000);
        await evaluate(call(settle, 4000));
        return '';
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
            } else if (method === 'Page.javascriptDialogOpening') {
                send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
            }
        });
        await send('Page.enable');
        await send('Runtime.enable');
        await send('Network.enable');
        await send('Network.setCacheDisabled', { cacheDisabled: true });
        await send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] });
        await send('Emulation.setDeviceMetricsOverride', metrics(variant.base.width, variant.base.height));
        await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
        await send('Emulation.setFocusEmulationEnabled', { enabled: true });
        await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${installProbe.toString()})()` });

        await open('');
        await evaluate(call(settle, 4000));
        if (config.portalOpen) await evaluate(`(() => { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); return true; })()`);
        await compare('title', 'タイトル');

        // 開始のボタンを押す
        const snapshot = await evaluate(call(collectSnapshot, { width: variant.base.width, height: variant.base.height, selectors: config.selectors, roles: ['start'], noStartFallback: config.noStart }));
        if (snapshot.elements.start.length === 0) {
            notes.push('開始のボタンがないので、タイトルだけ');
            return result();
        }
        const point = await evaluate(call(markedCenter, 'start', 0));
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
            await send('Input.dispatchMouseEvent', { type, x: point.x, y: point.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
        }
        await sleep(400);
        await evaluate(call(settle, 4000));
        const after = await evaluate(call(collectSnapshot, { width: variant.base.width, height: variant.base.height, selectors: config.selectors, roles: ['start'], keepStart: true }));
        if (after.elements.start.some((el) => el.inView && !el.covered)) {
            notes.push('開始できないので、タイトルだけ');
            return result();
        }
        const note = await playHalf();
        if (note) notes.push(note);
        await compare('play', note ? '始めた画面' : '途中の画面');
        return result();
    } catch (error) {
        return result(error.message.split('\n')[0]);
    } finally {
        if (sessionId) chrome.listeners.delete(sessionId);
        await chrome.cdp('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
    }
}

// ---- 流す・集める

const exitCode = (results) => (rankGames(results).some((g) => g.weight > 0) ? 1 : 0);

export async function runStress(options) {
    const all = listGames(gamesDir);
    const unknown = options.games.filter((game) => !all.includes(game));
    if (unknown.length > 0) throw new Error(`ゲームがありません: ${unknown.join(', ')}`);
    const games = shardGames(options.games.length > 0 ? options.games : all, options.shard);
    const tasks = games.flatMap((game) => {
        const config = gameConfig(game);
        return variantsOf(options, config).map((variant) => ({ config, variant }));
    });
    const out = resolve(options.out ?? mkdtempSync(join(tmpdir(), 'asobiba-layout-stress-')));
    mkdirSync(out, { recursive: true });
    const site = options.site ? resolve(options.site) : null;
    const server = await startStaticServer((pathname) => resolveFile(pathname, site));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const records = new Map();
    const results = [];
    let chrome = null;
    try {
        chrome = await startChrome();
        let next = 0;
        const worker = async () => {
            while (next < tasks.length) {
                const { config, variant } = tasks[next++];
                const r = await checkVariant(chrome, baseUrl, config, variant, { out, records });
                results.push(r);
                const count = r.scenes.reduce((n, s) => n + s.problems.filter((p) => p.weight > 0).length, 0);
                console.log(`${r.error || count > 0 ? 'NG  ' : 'OK  '} ${r.game} ${r.variant}${r.error ? `：${r.error}` : count > 0 ? `：${count} 件` : ''}`);
            }
        };
        await Promise.all(Array.from({ length: Math.min(options.jobs, tasks.length) }, worker));
    } finally {
        await chrome?.close();
        server.closeAllConnections();
        await new Promise((done) => server.close(done));
    }
    writeFileSync(join(out, 'stress.json'), `${JSON.stringify({ results }, null, 2)}\n`);
    writeFileSync(join(out, 'results.md'), `${formatStress(results)}\n`);
    console.log(`\n結果：${join(out, 'results.md')}`);
    process.exitCode = exitCode(results);
}

// 分けて流した stress.json を集めて、表を出す（--report）
export function reportStress(dir) {
    const results = readdirSync(dir, { recursive: true })
        .filter((file) => file.endsWith('stress.json'))
        .flatMap((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')).results);
    console.log(formatStress(results));
    process.exitCode = results.length === 0 ? 1 : exitCode(results);
}
