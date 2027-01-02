// 対局の途中（記録の 50%・90% のあたり）・ヒントを押した直後・終局の画面を撮り、はみ出しと文字の重なりを測る（ヘッドレス Chrome）
// 記録の作り方と保存の開き方は scripts/end-check.mjs と同じ。対局の進行役がある（CPU だけで打てる）ゲームが対象
// 進行役がないゲーム（パズル・ソリティアなど）は、始めた画面と、上の帯の時計・点数・手数を長くした画面を撮る
// --scenes（空白かカンマ区切り）を付けると、指定の場面だけを撮り、縮めて並べた一覧（sheet*.png）も作る。
//   reveal：途中の局面から、おすすめの手で対局を進め、一時的に出る演出（#reveal）が見えた瞬間（自分の札・相手のイベント・相手のスキルで最大3枚。出ている間はタイマーを止めて撮る）
// --size 390x844（空白かカンマ区切りで複数）を付けると、その大きさで撮る（画像の名前に大きさが付く。入口のページには効かない）
//   lose：CPU に打たせられないゲームで、時計を早回しして負けた結果の画面（play-shots-lose.mjs。1本の早回しは実時間で30秒まで）
//   title：タイトル（くわしい設定は閉じた状態と開いた状態） help：あそびかた lobby：部屋を作った直後 first：はじめての1局の案内 screens：そのゲームだけの画面（play-shots-rules.mjs の SCREENS） play：指定なしと同じ画面
// 使い方:
//   node scripts/play-shots.mjs chess go --out shots              games/ から直接配る
//   node scripts/play-shots.mjs chess --site _site --out shots    build-site.mjs で集めた _site/ を配る
//   node scripts/play-shots.mjs chess --scenes "title help" --out shots
//   node scripts/play-shots.mjs portal --site _site --out shots    入口のページ（--site が要る。場面は決まっていて、--scenes は効かない）
// 結果は --out のフォルダ（省くと一時フォルダ）の results.md と PNG。知らせるだけなので、問題があっても終了コード0
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gameConfig, resolveFile, startChrome, settle, call } from './layout-check.mjs';
import { SIZES, findRect, START_WORDS } from './layout-check-rules.mjs';
import { findSave, buildSave, titleSizes } from './end-check-rules.mjs';
import { LEVELS, RESUME, FINAL, RESULT, NEXT_TEXT, STORAGE_EXPR, simulate, prepare, visibleExpr, clickExpr } from './end-check.mjs';
import { RATIOS, SCREENS, parseShotArgs, chooseStop, overlapPairs, overlapTexts, barOutside, barOverButtons, clippedTexts, framedTexts, unframed, cutTexts, squashedButtons, describeProblems, toastProblems, formatShots, startNote, smallTextNote, ringNote, boardNote, changedText, changedItems, newMarks, needsSecondPress, hintNote, simulationNote, SHEET, sheetPages, PORTAL, cardProblems, screenSmallNote, motionNote, motionProblems, REVEAL_SELECTOR, REVEAL_SELECTORS, REVEAL_KINDS, REVEAL_LEVEL, revealKind, revealLabel, revealSummary, tapProblems } from './play-shots-rules.mjs';
import { LOSE_LIMIT_MS, LOSE_CHUNK_MS, loseInput, pointIn, fakeClock } from './play-shots-lose.mjs';
import { measureSmallText, smallTextSummary, SMALL_TEXT_PX } from './layout-measure.mjs';
import { listGames, publicDirOf } from './lib/games.mjs';
import { startStaticServer } from './lib/static-server.mjs';

const gamesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'games');
// --images のとき：外部の画像（公式サイトのカードの絵など）は読むが、対戦・記録のサーバーへの通信は止めたままにする
const OWN_SERVER = ['wss://*', 'https://*.amazonaws.com/*'];
let externalImages = false;

// 画面を撮る。--images のときは、画像の読み込みを最長8秒待つ
async function captureScreen(chrome, sessionId) {
    if (externalImages) {
        const wait = 'Promise.race([Promise.all([...document.images].filter((i) => i.checkVisibility() && !i.complete).map((i) => i.decode().catch(() => {}))), new Promise((r) => (window.__realSetTimeout ?? setTimeout)(r, 8000))]).then(() => new Promise((r) => (window.__realSetTimeout ?? setTimeout)(r, 500)))';
        await chrome.cdp('Runtime.evaluate', { expression: wait, awaitPromise: true }, sessionId);
    }
    return chrome.cdp('Page.captureScreenshot', { format: 'png' }, sessionId);
}

const SEED = 20260101;
const GAME_TIMEOUT = 180000;  // 1本の上限
const STILL_MS = 3000;        // 記録がこれだけ変わらなければ、止まったとみなす
const ROUNDS = 5;             // 終局まで進まないときに、切り直す回数の上限
const NEXT_CLICKS = 6;
const LATER_MS = 6000;        // 途中の局面を作れないゲームで、始めてから2枚目を撮るまでの間
const GUARD_MS = 450;         // 結果の窓は、開いた直後の押しを受け付けない

// はじめの設定が1人用のゲーム：CPU と遊ぶように、開始の前に順に押すボタン（1人用では、記録の続きを CPU に打たせられない）
const BEFORE_START = {
    set: ['[data-mode="cpu"]'],
    yahtzee: ['#cpus-up'],
    'high-low': ['#count [data-value="2"]', '#rival [data-value="cpu"]']
};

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
    // 中身のない重ね（演出用の入れ物）は、窓として数えない
    const dialogs = [...document.querySelectorAll('dialog[open], [role="dialog"], [id$="overlay"], #overlay-result, #result, [data-result-guard]')]
        .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && Number(getComputedStyle(el).opacity) !== 0
            && (el.textContent.trim() !== '' || el.querySelector('button, img, svg, canvas')));
    if (dialogs.length === 0) return 'none';
    for (const dialog of dialogs.reverse()) {
        const button = [...dialog.querySelectorAll('button, [role="button"]')].find((b) => {
            const text = `${b.textContent.trim()} ${b.getAttribute('aria-label') ?? ''}`.trim();
            return b.getClientRects().length > 0 && !b.disabled && !/もう一度|新し|タイトル|やめる/.test(text)
                && (/閉じる|盤を見る|盤面を見る|^[×✕✖]/.test(text) || /(^|[-_ ])close($|[-_ ])/.test(`${b.id} ${b.className}`)
                    // 結果の窓の「表を見る」「場を見る」「盤面」など
                    || /^result-(board|look|view)$/.test(b.id));
        });
        if (button) {
            button.click();
            return 'closed';
        }
    }
    return 'stuck';
}

// 横の幅、画面の外に出たボタン、重なる文字、上の帯と番の表示の文字の切れ、ボタンの字のはみ出しを測る。モーダルの窓が開いていれば、その中だけを見る
function measureScreen({ width, height, pageScrolls = false }) {
    const modal = [...document.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).at(-1);
    const scope = modal ?? document.body;
    const visible = (el) => {
        for (let n = el; n; n = n.parentElement) {
            const style = getComputedStyle(n);
            if (style.display === 'none' || Number(style.opacity) === 0) return false;
        }
        // 閉じた details の中は、場所はあっても描かれていない
        if (el.closest('details:not([open]) > :not(summary)')) return false;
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
        // ページを縦に送る画面では、窓が開いていなければ、上下の外は送れば届く
        if (axis === 'y' && pageScrolls && !modal) continue;
        if (axis && !inScroller(el, axis)) buttons.push({ axis, label: short(el.textContent || el.getAttribute('aria-label') || '') || el.id || el.tagName.toLowerCase() });
    }

    // 文字を直接持つ見えている要素の、文字の範囲を集める（svg の中は地図の名前などの重なりが普通なので見ない）
    const elements = [];
    const ids = new Map();
    const idOf = (el) => {
        if (!ids.has(el)) ids.set(el, ids.size);
        return ids.get(el);
    };
    const rects = [];
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node && rects.length < 600; node = walker.nextNode()) {
        const el = node.parentElement;
        if (!node.textContent.trim() || !el || el.closest('svg') || !visible(el)) continue;
        // 同じ文かどうかは、いちばん近い行内でない要素で決める
        let block = el;
        while (block.parentElement && /^(inline|contents)$/.test(getComputedStyle(block).display)) block = block.parentElement;
        const path = [];
        for (let n = el; n; n = n.parentElement) path.push(idOf(n));
        const whole = block.textContent.trim().replace(/\s+/g, ' ');
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
            let { left, top, right, bottom } = rect;
            // 切り取る親があれば、見えている部分だけにする
            for (let n = el; n && n !== document.body; n = n.parentElement) {
                const style = getComputedStyle(n);
                if (style.display === 'contents' || (style.overflowX === 'visible' && style.overflowY === 'visible')) continue;
                const clip = n.getBoundingClientRect();
                left = Math.max(left, clip.left);
                top = Math.max(top, clip.top);
                right = Math.min(right, clip.right);
                bottom = Math.min(bottom, clip.bottom);
            }
            if (right - left > 0 && bottom - top > 0 && right > 0 && bottom > 0 && left < width && top < height) {
                elements.push(el);
                rects.push({ el: idOf(el), path, block: idOf(block), text: whole.length <= 16 ? whole : short(node.textContent), left, top, right, bottom });
            }
        }
    }
    window.__shotTexts = elements;

    // 上の帯と番の表示：帯の文字の矩形（切り取る前）と、文字を切り取る要素を集める
    const BARS = 'header, .header, .bar, .topbar, #topbar';
    const STATUS = '#status, .status, .turn-info, #turn-info, .turn-label';
    const roots = [...scope.querySelectorAll(`${BARS}, ${STATUS}`)];
    // 名前の欄は、わざと縮むので見ない。読み上げ用の小さい要素も除く
    const skip = (el) => {
        for (let n = el; n && n !== scope; n = n.parentElement) {
            if (/(^|[-_ ])(name|nm)($|[-_ ])/i.test(`${n.id} ${n.getAttribute('class') ?? ''}`)) return true;
            const r = n.getBoundingClientRect();
            if (getComputedStyle(n).position === 'absolute' && (r.width <= 1 || r.height <= 1)) return true;
        }
        return false;
    };
    const label = (el) => (el.id ? `#${el.id}` : el.classList.length ? `.${el.classList[0]}` : el.tagName.toLowerCase());
    const long = (text) => text.trim().replace(/\s+/g, ' ').slice(0, 20);
    const textRects = (el) => {
        const list = [];
        const inside = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = inside.nextNode(); node; node = inside.nextNode()) {
            const parent = node.parentElement;
            if (!node.textContent.trim() || parent.closest('svg') || !visible(parent) || skip(parent)) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const r of range.getClientRects()) if (r.width > 0 && r.height > 0) list.push({ node, parent, r });
        }
        return list;
    };
    const barTexts = [];
    for (const bar of scope.querySelectorAll(BARS)) {
        // 箱のない親（display: contents）は高さが 0 と測られるので、箱のある祖先を枠にする
        let holder = bar.parentElement;
        while (holder.parentElement && getComputedStyle(holder).display === 'contents') holder = holder.parentElement;
        const frame = holder.getBoundingClientRect();
        for (const { node, parent, r } of textRects(bar)) {
            if (!inScroller(parent, 'y')) barTexts.push({ label: label(bar), text: long(node.textContent), top: r.top, bottom: r.bottom, frameTop: frame.top, frameBottom: frame.bottom });
        }
    }
    // 帯の文字の見えている範囲と、帯のボタンの範囲
    const barButtons = [...scope.querySelectorAll(BARS)].flatMap((bar) => [...bar.querySelectorAll('button, a[href]')])
        .filter((el) => visible(el) && el.getBoundingClientRect().width >= 2);
    const seenTexts = [];
    for (const bar of scope.querySelectorAll(BARS)) {
        for (const { node, parent, r } of textRects(bar)) {
            let { left, right, top, bottom } = r;
            for (let n = parent; n && n !== document.body; n = n.parentElement) {
                const style = getComputedStyle(n);
                if (style.display === 'contents' || (style.overflowX === 'visible' && style.overflowY === 'visible')) continue;
                const clip = n.getBoundingClientRect();
                left = Math.max(left, clip.left);
                right = Math.min(right, clip.right);
                top = Math.max(top, clip.top);
                bottom = Math.min(bottom, clip.bottom);
            }
            const inside = barButtons.flatMap((b, i) => (b.contains(parent) ? [i] : []));
            seenTexts.push({ label: label(bar), text: long(node.textContent), left, right, top, bottom, inside });
        }
    }
    const buttonRects = barButtons.map((b) => {
        const { left, right, top, bottom } = b.getBoundingClientRect();
        return { left, right, top, bottom };
    });
    const icons = barButtons.filter((b) => !b.textContent.trim() && b.querySelector('svg, img')).map((b) => ({ label: b.getAttribute('aria-label') || b.id, width: b.getBoundingClientRect().width }));
    const boxes = [];
    for (const el of new Set(roots.flatMap((root) => [root, ...root.querySelectorAll('*')]))) {
        if (el.closest('svg') || !visible(el) || skip(el) || el.clientWidth <= 1) continue;
        const inner = textRects(el);
        if (inner.length === 0) continue;
        const style = getComputedStyle(el);
        const path = [];
        for (let n = el; n; n = n.parentElement) path.push(idOf(n));
        boxes.push({
            el: idOf(el), path, label: label(el), text: long(el.textContent),
            clips: ['hidden', 'clip'].includes(style.overflowX),
            scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
            centered: style.justifyContent === 'center',
            left: el.getBoundingClientRect().left, textLeft: Math.min(...inner.map((t) => t.r.left))
        });
    }
    // 帯と番の表示の外で、切り取る親を持つ文字（切れているかは clippedTexts で決める）
    const outer = [];
    const all = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let node = all.nextNode(); node && outer.length < 2000; node = all.nextNode()) {
        const el = node.parentElement;
        if (!node.textContent.trim() || !el || el.closest('svg') || el.closest(`${BARS}, ${STATUS}`) || !visible(el) || !el.checkVisibility()) continue;
        let moving = false;
        for (let n = el; n; n = n.parentElement) moving ||= n.getAnimations().some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity);
        const clips = [];
        for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
            const style = getComputedStyle(n);
            if (style.display === 'contents' || (style.overflowX === 'visible' && style.overflowY === 'visible')) continue;
            const r = n.getBoundingClientRect();
            // 「…」は、余白の内側で切れる
            const pad = (side) => (style.textOverflow === 'ellipsis' ? parseFloat(style[`padding${side}`]) + parseFloat(style[`border${side}Width`]) : 0);
            clips.push({ x: style.overflowX, y: style.overflowY, left: r.left + pad('Left'), right: r.right - pad('Right'), top: r.top, bottom: r.bottom,
                ellipsis: style.textOverflow === 'ellipsis', clamp: style.webkitLineClamp !== 'none' });
        }
        if (clips.length === 0) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const { left, right, top, bottom, width: w, height: h } of range.getClientRects()) {
            if (w > 0 && h > 0) outer.push({ label: label(el), text: long(el.textContent), left, right, top, bottom, clips, moving });
        }
    }
    // ボタンの字と、そのボタンの箱（はみ出しは spilledTexts で決める）。絶対配置の飾り（角の数の札など）は除く
    const inButtons = [];
    for (const button of scope.querySelectorAll('button, [role="button"]')) {
        const box = button.getBoundingClientRect();
        if (box.width < 2 || box.height < 2 || !visible(button)) continue;
        const inside = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
        for (let node = inside.nextNode(); node; node = inside.nextNode()) {
            const parent = node.parentElement;
            if (!node.textContent.trim() || parent.closest('svg') || !visible(parent)) continue;
            let floating = false;
            for (let n = parent; n && n !== button; n = n.parentElement) floating ||= /^(absolute|fixed)$/.test(getComputedStyle(n).position);
            if (floating) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const rect of range.getClientRects()) {
                let { left, top, right, bottom } = rect;
                // overflow で切っている分（「…」など）は、見えないので数えない
                for (let n = parent; n; n = n === button ? null : n.parentElement) {
                    const style = getComputedStyle(n);
                    if (style.display === 'contents' || (style.overflowX === 'visible' && style.overflowY === 'visible')) continue;
                    const clip = n.getBoundingClientRect();
                    left = Math.max(left, clip.left);
                    top = Math.max(top, clip.top);
                    right = Math.min(right, clip.right);
                    bottom = Math.min(bottom, clip.bottom);
                }
                if (right - left < 1 || bottom - top < 1) continue;
                const label = button.id ? `#${button.id}` : button.classList.length ? `.${button.classList[0]}` : 'button';
                inButtons.push({ label, text: long(button.textContent), left, top, right, bottom, box: { left: box.left, top: box.top, right: box.right, bottom: box.bottom } });
            }
        }
    }
    return { scrollWidth: document.documentElement.scrollWidth, buttons, rects, barTexts, boxes, seenTexts, buttonRects, icons, outer, inButtons };
}

// 文字の範囲の中の数点で、手前に何があるかを集める（読めないかは hiddenTexts で決める）。覆われた点がある文だけを返す
function measureHidden({ width, height, pageScrolls = false }) {
    const modal = [...document.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).at(-1);
    const scope = modal ?? document.body;
    // 押せない指定（pointer-events: none）の飾りや文も、測る間だけは当たるようにする
    const probe = document.head.appendChild(document.createElement('style'));
    probe.textContent = '*, *::before, *::after { pointer-events: auto !important; }';
    const shown = (el) => {
        let opacity = 1;
        for (let n = el; n; n = n.parentElement) {
            const style = getComputedStyle(n);
            if (style.display === 'none') return false;
            opacity *= Number(style.opacity);
        }
        // 閉じた details の中は、場所はあっても描かれていない（checkVisibility が false）
        return opacity >= 0.5 && el.checkVisibility() && getComputedStyle(el).visibility !== 'hidden';
    };
    // 下の文字を見えなくするもの（地の色・絵）。透明な入れ物や、画面全体に敷いた描画面は数えない
    const paints = (el, x, y) => {
        const r = el.getBoundingClientRect();
        if (x < r.left || x > r.right || y < r.top || y > r.bottom || !shown(el)) return false;
        if (el instanceof SVGElement) return el.ownerSVGElement !== null && getComputedStyle(el).fill !== 'none';
        if (el.tagName === 'CANVAS') return r.width < width * 0.8 || r.height < height * 0.8;
        if (/^(IMG|VIDEO|INPUT|SELECT)$/.test(el.tagName)) return true;
        const style = getComputedStyle(el);
        const color = style.backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];
        return style.backgroundImage !== 'none' || (color.length >= 3 && (color[3] ?? 1) >= 0.5);
    };
    const WINDOWS = 'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"], [popover], [id*="overlay"], [class*="overlay"], #result, [data-result-guard]';
    const NOTICES = '[id*="toast"], [class*="toast"], [class*="callout"], [class*="banner"], [role="status"], [role="alert"], [aria-live], .round-recap, .fs-card, .fs-ring';
    // 盤の字の上に乗る駒（一部だけ隠れる分は、遊びの形なので数えない）
    const PIECES = '[class*="piece"], [class*="token"], [class*="pawn"], [class*="meeple"], [class*="agent"]';
    const facts = (cover, el) => {
        const outer = (selector) => {
            const found = cover.closest(selector);
            return Boolean(found) && !found.contains(el);
        };
        const chain = [];
        for (let n = cover; n && !n.contains(el); n = n.parentElement) chain.push(n);
        const top = chain.at(-1);
        // 共通の親の下で、文の側と覆う側が、同じ種類の兄弟（手札や山の札）
        let mine = el;
        while (mine.parentElement && mine.parentElement !== top.parentElement) mine = mine.parentElement;
        const fanned = mine !== top && mine.parentElement === top.parentElement && mine.tagName === top.tagName
            && (mine.classList[0] ? mine.classList[0] === top.classList[0] : /^(LI|BUTTON|IMG)$/.test(mine.tagName));
        const area = (n) => {
            const r = n.getBoundingClientRect();
            return r.width >= width * 0.8 && r.height >= height * 0.6 && getComputedStyle(n).position !== 'static';
        };
        const stuck = chain.some((n) => /^(fixed|sticky)$/.test(getComputedStyle(n).position));
        let scrolls = pageScrolls && document.documentElement.scrollHeight > height + 1;
        for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
            scrolls ||= /^(auto|scroll)$/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1;
        }
        return {
            window: outer(WINDOWS) || chain.some(area),
            notice: outer(NOTICES),
            piece: outer(PIECES),
            moving: chain.some((n) => n.getAnimations().some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)),
            fanned,
            scrollable: stuck && scrolls
        };
    };
    const texts = new Map();
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node && texts.size < 600; node = walker.nextNode()) {
        const el = node.parentElement;
        if (!/[\p{L}\p{N}]/u.test(node.textContent) || !el || el.closest('svg, [aria-hidden="true"], option') || !shown(el)) continue;
        if (/, 0\)$/.test(getComputedStyle(el).color)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
            let { left, top, right, bottom } = rect;
            // 切り取る親の外（送る欄の外も）は、隠れているのではなく出ていない
            for (let n = el; n && n !== document.body; n = n.parentElement) {
                const style = getComputedStyle(n);
                if (style.display === 'contents' || (style.overflowX === 'visible' && style.overflowY === 'visible')) continue;
                const clip = n.getBoundingClientRect();
                left = Math.max(left, clip.left);
                top = Math.max(top, clip.top);
                right = Math.min(right, clip.right);
                bottom = Math.min(bottom, clip.bottom);
            }
            if (right - left < 4 || bottom - top < 4) continue;
            for (const fx of [0.1, 0.3, 0.5, 0.7, 0.9]) {
                for (const fy of [0.35, 0.65]) {
                    const x = left + (right - left) * fx;
                    const y = top + (bottom - top) * fy;
                    if (x < 0 || y < 0 || x >= width || y >= height) continue;
                    const stack = document.elementsFromPoint(x, y);
                    const own = stack.findIndex((n) => el.contains(n));
                    const cover = stack.slice(0, own < 0 ? stack.length : own).find((n) => !n.contains(el) && !el.contains(n) && paints(n, x, y));
                    if (!texts.has(el)) {
                        const label = el.id ? `#${el.id}` : el.classList.length ? `.${el.classList[0]}` : el.tagName.toLowerCase();
                        texts.set(el, { label, text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 20), points: [] });
                    }
                    texts.get(el).points.push(cover ? facts(cover, el) : null);
                }
            }
        }
    }
    probe.remove();
    return [...texts.values()].filter((t) => t.points.some(Boolean));
}

// 重なりの候補（overlapPairs の返り値）のうち、両方の文字が見えているものだけを true にする
// 重なりの中央に積まれた要素を上から調べ、下の文字より手前に不透明なもの（扇の上の札・窓・その背景）があれば隠れている
function visiblePairs(pairs, { width, height }) {
    const elements = window.__shotTexts;
    const opaque = (el) => {
        if (/^(IMG|CANVAS|VIDEO|INPUT|SELECT|svg)$/.test(el.tagName)) return true;
        const style = getComputedStyle(el);
        const color = style.backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];
        return style.backgroundImage !== 'none' || (color.length >= 3 && (color[3] ?? 1) >= 0.5);
    };
    const covers = (el, x, y) => {
        const r = el.getBoundingClientRect();
        if (x < r.left || x > r.right || y < r.top || y > r.bottom) return false;
        // 画面全体に重ねた固定の要素（薄い背景の窓）も、裏の文字を隠すとみなす
        return opaque(el) || (getComputedStyle(el).position === 'fixed' && r.width >= width * 0.9 && r.height >= height * 0.9);
    };
    return pairs.map(({ a, b, x, y }) => {
        const stack = document.elementsFromPoint(x, y);
        const at = [stack.indexOf(elements[a]), stack.indexOf(elements[b])];
        if (at.includes(-1)) return false;
        const lower = stack[Math.max(...at)];
        return !stack.slice(0, Math.max(...at)).some((el) => !el.contains(lower) && covers(el, x, y));
    });
}

// 出ている知らせと盤の範囲を返す。知らせが出ていなければ null
function measureToast() {
    const toast = [...document.querySelectorAll('#toast, .toast')].find((el) => {
        const style = getComputedStyle(el);
        return el.textContent.trim() && el.getClientRects().length > 0 && style.visibility !== 'hidden' && Number(style.opacity) > 0.9;
    });
    if (!toast) return null;
    const rect = (el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return { left, right, top, bottom };
    };
    const board = document.querySelector('#board');
    const seen = board?.getClientRects().length ? rect(board) : null;
    // スクロールする盤は、枠の中の見えている部分だけにする
    for (let n = board?.parentElement; seen && n && n !== document.body; n = n.parentElement) {
        const style = getComputedStyle(n);
        if (style.display === 'contents' || (style.overflowX === 'visible' && style.overflowY === 'visible')) continue;
        const clip = rect(n);
        for (const side of ['left', 'top']) seen[side] = Math.max(seen[side], clip[side]);
        for (const side of ['right', 'bottom']) seen[side] = Math.min(seen[side], clip[side]);
    }
    return { text: toast.textContent.trim(), toast: rect(toast), board: seen };
}

// 上の帯の数を、長く遊んだときの長さにして止める（時計は1時間、点数は6けた、ほかは3けた。ゲームの描き直しでは変わらない）。
// 帯の高さの前後を返す。帯がなければ null
function fillBar() {
    const bar = [...document.querySelectorAll('.topbar')].find((el) => el.getClientRects().length > 0);
    if (!bar) return null;
    const before = bar.getBoundingClientRect().height;
    const fix = (el, html) => {
        el.innerHTML = html;
        for (const name of ['innerHTML', 'textContent']) Object.defineProperty(el, name, { get: () => el.innerText, set: () => {} });
    };
    const progress = bar.querySelector('#game-progress');
    if (progress) {
        // 共通部品のパズル
        fix(progress, '1 / 3・むずかしい');
        fix(bar.querySelector('#timer'), '1:02:03<span class="penalty">+0:30</span>');
    } else {
        for (const el of [...bar.querySelectorAll('*')].filter((n) => n.children.length === 0 && /\d/.test(n.textContent))) {
            const digits = /score/i.test(`${el.id} ${el.className}`) ? '123456' : '888';
            const text = el.textContent;
            fix(el, /\d+:\d\d/.test(text) ? text.replace(/\d+:\d\d(:\d\d)?/, '1:02:03') : text.replace(/\d[\d,]*/, digits));
        }
    }
    return { before, after: bar.getBoundingClientRect().height };
}

// 読み上げの欄と #message の文
function readMessages() {
    // 時計の欄は、ヒントと関係なく変わるので見ない
    return [...document.querySelectorAll('[role="status"], [role="alert"], [role="log"], output, [aria-live]:not([aria-live="off"]), #message')]
        .filter((el) => !el.closest('[role="timer"], [class*="clock" i], [class*="timer" i]'))
        .map((el) => el.textContent.trim().replace(/\s+/g, ' '));
}

// 見えている、おすすめ・ヒントの印が付いた要素（class か id の名前で見る。ヒントのボタン自体は除く）
function readMarks() {
    const word = /recommend|suggest|hint|advice/i;
    const selector = ['recommend', 'suggest', 'hint', 'advice'].flatMap((w) => [`[class*="${w}" i]`, `[id*="${w}" i]`]).join(', ');
    const shown = (el) => {
        if (el.getClientRects().length === 0 || getComputedStyle(el).visibility === 'hidden') return false;
        for (let n = el; n; n = n.parentElement) if (Number(getComputedStyle(n).opacity) === 0) return false;
        return true;
    };
    return [...document.querySelectorAll(selector)].filter((el) => !el.closest('#hint') && shown(el)).map((el) => {
        const classes = el.getAttribute('class') ?? '';
        const name = classes.split(/\s+/).filter((c) => word.test(c)).map((c) => `.${c}`).join('') || `#${el.id}`;
        return { name, key: `${el.tagName} ${el.id} ${classes} ${el.textContent.trim().slice(0, 20)}` };
    });
}

// くわしい設定を開く。なければ false
function openMore() {
    const details = document.querySelector('details.more-settings');
    if (!details || details.getClientRects().length === 0) return false;
    details.open = true;
    return true;
}

// 開いたくわしい設定を含む、縦に送れる入れ物を、端まで送る。送る分がなければ false
function scrollMore(toEnd) {
    const details = document.querySelector('details.more-settings');
    let box = null;
    for (let n = details.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
        if (['auto', 'scroll'].includes(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 8) {
            box = n;
            break;
        }
    }
    box ??= document.scrollingElement;
    if (box.scrollHeight <= box.clientHeight + 8) return false;
    box.scrollTop = toEnd ? box.scrollHeight : 0;
    return true;
}

// あそびかたの窓に印を付け、共通のタブの中身をすべて出す。窓がなければ null
function openHelpPanels() {
    const area = (el) => { const r = el.getBoundingClientRect(); return getComputedStyle(el).visibility === 'hidden' ? 0 : r.width * r.height; };
    const window_ = [...document.querySelectorAll('dialog[open]')].at(-1)
        ?? [...document.querySelectorAll('[id*="help"]:not(button), #rules')].filter((el) => area(el) > 10000).sort((a, b) => area(b) - area(a))[0];
    if (!window_) return null;
    window_.setAttribute('data-shot-help', '');
    for (const panel of window_.querySelectorAll('.help-tabs-panel')) panel.hidden = false;
    return { ownTabs: [...window_.querySelectorAll('[role="tab"]')].some((tab) => !tab.classList.contains('help-tabs-tab')) };
}

// あそびかたの窓の範囲と、窓の中で縦に隠れている高さ
function measureHelp() {
    const window_ = document.querySelector('[data-shot-help]');
    const hidden = [window_, ...window_.querySelectorAll('*')]
        .filter((el) => el.clientHeight > 60 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowY))
        .map((el) => el.scrollHeight - el.clientHeight);
    const { left, top, width, height } = window_.getBoundingClientRect();
    return { rest: Math.max(0, ...hidden), clip: { x: Math.max(0, left), y: Math.max(0, top), width, height } };
}

// いちばん多く隠れている入れ物を、1画面分ずつ送る
function scrollHelp(page) {
    const window_ = document.querySelector('[data-shot-help]');
    const box = [window_, ...window_.querySelectorAll('*')]
        .filter((el) => el.clientHeight > 60 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowY))
        .sort((a, b) => (b.scrollHeight - b.clientHeight) - (a.scrollHeight - a.clientHeight))[0];
    if (box) box.scrollTop = page * (box.clientHeight - 24);
}

// あそびかたの窓の字の、画面上の大きさ
function helpTexts() {
    const window_ = document.querySelector('[data-shot-help]');
    const found = [];
    const walker = document.createTreeWalker(window_, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const el = node.parentElement;
        const text = node.textContent.trim().replace(/\s+/g, ' ').slice(0, 10);
        if (!text || el.getClientRects().length === 0 || getComputedStyle(el).visibility === 'hidden' || el.closest('.help-tabs-sr, style, title, desc, defs')) continue;
        let size = parseFloat(getComputedStyle(el).fontSize);
        if (el instanceof SVGElement) {
            const m = el.getScreenCTM?.();
            if (m) size *= Math.hypot(m.c, m.d);
        } else if (el.offsetWidth > 0) {
            size *= el.getBoundingClientRect().width / el.offsetWidth;   // 縮小して置いた図
        }
        if (size > 0) found.push({ text, size });
    }
    return found;
}

// はじめての案内の欄と枠の状態。どちらも見えていなければ null
function measureGuide() {
    const card = document.querySelector('.fs-card');
    const ring = document.querySelector('.fs-ring');
    if (!card || !ring || getComputedStyle(card).visibility === 'hidden') return null;
    const rect = (el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return { left, right, top, bottom };
    };
    const r = rect(ring);
    const x = (r.left + r.right) / 2;
    const y = (r.top + r.bottom) / 2;
    const under = [];
    for (let n = document.elementFromPoint(x, y); n && n !== document.body; n = n.parentElement) under.push(rect(n));
    const board = document.querySelector('#board');
    return { text: card.querySelector('p').textContent, ring: r, under, x, y, board: board?.getClientRects().length ? rect(board) : null };
}

// 入口のページの、画面に出ている札で、名前が札からはみ出す・切れるもの、☆ や ? に重なるものを返す
function measureCards() {
    const cut = [];
    const overlap = [];
    if (document.querySelector('dialog[open]:modal')) return { cut, overlap };
    for (const li of document.querySelectorAll('#games li, .shelf-list li')) {
        const name = li.querySelector('.name');
        const card = li.querySelector('a');
        if (!name || !card || name.getClientRects().length === 0) continue;
        const frame = card.getBoundingClientRect();
        if (frame.bottom <= 0 || frame.top >= innerHeight || frame.right <= 0 || frame.left >= innerWidth) continue;
        const range = document.createRange();
        range.selectNodeContents(name);
        const rects = [...range.getClientRects()];
        const style = getComputedStyle(name);
        if (rects.some((r) => r.left < frame.left - 1 || r.right > frame.right + 1 || r.bottom > frame.bottom + 1)
            || (style.overflowX !== 'visible' && name.scrollWidth > name.clientWidth + 1)) cut.push(name.textContent.trim());
        const buttons = [...li.querySelectorAll('.fav, .info span')].filter((el) => el.getClientRects().length > 0).map((el) => el.getBoundingClientRect());
        if (buttons.some((b) => rects.some((r) => Math.min(r.right, b.right) - Math.max(r.left, b.left) > 2
            && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 2))) overlap.push(name.textContent.trim());
    }
    return { cut, overlap };
}

// press を押し、始まった動きをすべて at ミリ秒で止める。then は止めたまま続けて押し、引き継がれた動きもその時刻で止める
// 返すのは、止めた動き（element.animate のもの）ごとの、最終位置との差（moved）と、then の前後の位置の差（tapped。引き継がれていなければ null）
function freezeMotion({ press, at, then }) {
    const shown = (selector) => [...document.querySelectorAll(selector)].find((e) => e.getClientRects().length > 0 && !e.disabled);
    const button = shown(press);
    if (!button) return null;
    window.__shotHold = true;
    const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    const distance = (a, b) => Math.round(Math.hypot(a[0] - b[0], a[1] - b[1]));
    const keyOf = (el) => {
        const card = el.closest('[data-uid]');
        return card ? `${card.dataset.uid} ${card === el ? '' : el.className}` : null;
    };
    const freeze = (time) => document.getAnimations().flatMap((animation) => {
        animation.pause();
        if (time !== null) animation.currentTime = time;
        if (animation.constructor.name !== 'Animation') return [];   // CSS の動きは数えない
        const el = animation.effect.target;
        const now = animation.currentTime;
        const position = center(el);
        animation.currentTime = animation.effect.getComputedTiming().endTime - 1;   // 終わりまで進めると片付くので、直前で測る
        const end = center(el);
        animation.currentTime = now;
        return [{ el, key: keyOf(el), position, moved: distance(position, end) }];
    });
    button.click();
    const before = freeze(at);
    let tapped = null;
    if (then) {
        shown(then)?.click();
        const after = freeze(null);
        tapped = before.map((motion) => {
            const same = after.find((each) => each.el === motion.el || (motion.key !== null && each.key === motion.key));
            return same ? distance(same.position, motion.position) : null;
        });
    }
    return { moved: before.map((motion) => motion.moved), tapped };
}

// reveal の場面だけ、読み込む前に入れる：__shotHold の間は、時間が来たタイマーを呼ばずにためる（出ている演出を消さず、対局も進めない）
function holdTimers() {
    const realSet = window.setTimeout.bind(window);
    const realClear = window.clearTimeout.bind(window);
    const waiting = new Map();
    window.__realSetTimeout = realSet;
    window.__shotHold = false;
    window.setTimeout = (fn, ms, ...args) => {
        if (typeof fn !== 'function') return realSet(fn, ms, ...args);
        const id = realSet(() => {
            if (window.__shotHold) waiting.set(id, () => fn(...args));
            else fn(...args);
        }, ms);
        return id;
    };
    window.clearTimeout = (id) => {
        waiting.delete(id);
        realClear(id);
    };
    window.__shotRelease = () => {
        window.__shotHold = false;
        window.__shotReveal = null;
        for (const [id, run] of waiting) {
            realSet(() => {
                if (!window.__shotHold && waiting.delete(id)) run();
            }, 0);
        }
    };
}

// 演出の要素に新しい中身が見えたら、タイマーを止めて、中身を window.__shotReveal に置く
function watchReveal(selector) {
    let last = '';
    const check = () => {
        const el = document.querySelector(selector);
        const shown = el && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && el.innerHTML.trim() !== '';
        if (!shown) {
            last = '';
            return;
        }
        if (el.innerHTML === last) return;
        last = el.innerHTML;
        window.__shotHold = true;
        window.__shotReveal = { classes: el.firstElementChild?.getAttribute('class') ?? '', text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 60) };
    };
    new MutationObserver(check).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    return true;
}

// 人の番で演出が出ていなければ、おすすめの手を打つ
function playHint(selector) {
    const el = document.querySelector(selector);
    if (window.__shotHold || (el && !el.hidden && el.getClientRects().length > 0 && el.innerHTML.trim() !== '')) return false;
    const app = window.__app;
    if (!app?.controller || (app.canAct && !app.canAct())) return false;
    const command = app.controller.hint?.();
    if (command) {
        if (app.send) app.send(command);
        else app.controller.send(command);
        return true;
    }
    const shown = (b) => b && !b.disabled && b.getClientRects().length > 0;
    let button = [...document.querySelectorAll('.recommended')].find(shown);
    if (!button) {
        const hint = document.querySelector('#hint');
        if (shown(hint)) hint.click();
        button = [...document.querySelectorAll('.recommended')].find(shown);
    }
    button?.click();
    return Boolean(button);
}

// ---- 1つのゲーム

// 保存のないページを1つ開く。時間の上限はこのページ全体で GAME_TIMEOUT（page.renew で数え直す）
async function openPage(chrome, baseUrl, game, size) {
    let started = Date.now();
    const errors = [];
    const { browserContextId } = await chrome.cdp('Target.createBrowserContext', { disposeOnDetach: true });
    const page = { sessionId: null, errors };
    let loaded = false;
    let limit = GAME_TIMEOUT;
    const left = () => Math.max(500, started + limit - Date.now());
    page.renew = (ms) => { started = Date.now(); limit = ms; };
    page.evaluate = async (expression) => {
        const result = await Promise.race([
            chrome.cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, page.sessionId),
            sleep(left()).then(() => { throw new Error(`時間切れ（${limit / 1000} 秒）`); })
        ]);
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
        return result.result.value;
    };
    page.waitFor = async (check, ms) => {
        const end = Date.now() + Math.min(ms, left());
        while (Date.now() < end) {
            const value = await check();
            if (value) return value;
            await sleep(200);
        }
        return null;
    };
    page.open = async (path) => {
        loaded = false;
        const root = game === PORTAL ? '' : `${game}/`;   // 入口のページは、サイトの直下
        await chrome.cdp('Page.navigate', { url: `${baseUrl}/${root}${path}` }, page.sessionId);
        if (!await page.waitFor(() => loaded, 15000)) throw new Error('読み込みが終わらない（15 秒）');
    };
    page.takeErrors = () => [...new Set(errors.splice(0))];
    page.motion = (on) => chrome.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'no-preference' : 'reduce' }] }, page.sessionId);
    page.resize = (width, height) => chrome.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true }, page.sessionId);
    page.capture = async (file, clip) => {
        const { data } = await chrome.cdp('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 }, captureBeyondViewport: true } : {}) }, page.sessionId);
        writeFileSync(file, Buffer.from(data, 'base64'));
    };
    page.click = async (x, y) => {
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
            await chrome.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, page.sessionId);
        }
    };
    page.close = async () => {
        if (page.sessionId) chrome.listeners.delete(page.sessionId);
        await chrome.cdp('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
    };
    try {
        const { targetId } = await chrome.cdp('Target.createTarget', { url: 'about:blank', browserContextId });
        ({ sessionId: page.sessionId } = await chrome.cdp('Target.attachToTarget', { targetId, flatten: true }));
        const images = new Map();   // 読んでいる画像（--images のとき）
        chrome.listeners.set(page.sessionId, (method, params) => {
            if (method === 'Runtime.exceptionThrown') {
                const d = params.exceptionDetails;
                errors.push(`例外：${(d.exception?.description ?? d.text ?? '').split('\n')[0]}`);
            } else if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
                errors.push(`console.error：${params.args.map((a) => a.value ?? a.description ?? '').join(' ').split('\n')[0]}`);
            } else if (method === 'Page.loadEventFired') {
                loaded = true;
            } else if (externalImages && method === 'Network.requestWillBeSent' && params.type === 'Image') {
                images.set(params.requestId, params.request.url);
            } else if (externalImages && method === 'Network.responseReceived' && images.has(params.requestId) && params.response.status >= 400) {
                errors.push(`画像が読めない（${new URL(params.response.url).host}）：HTTP ${params.response.status}`);
            } else if (externalImages && method === 'Network.loadingFailed' && images.has(params.requestId) && !params.canceled) {
                errors.push(`画像が読めない（${new URL(images.get(params.requestId)).host}）：${params.blockedReason ?? params.errorText}`);
            }
        });
        for (const [method, params] of [
            ['Page.enable', {}], ['Runtime.enable', {}], ['Network.enable', {}], ['Network.setCacheDisabled', { cacheDisabled: true }],
            ['Network.setBlockedURLs', { urls: externalImages ? OWN_SERVER : ['https://*', 'wss://*'] }],
            ['Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: size.mobile === false ? 1 : 2, mobile: size.mobile !== false }],
            ['Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }],
            ['Emulation.setFocusEmulationEnabled', { enabled: true }],
            ['Page.addScriptToEvaluateOnNewDocument', { source: `(${seedRandom.toString()})(${SEED})` }]
        ]) await chrome.cdp(method, params, page.sessionId);
    } catch (error) {
        await page.close();
        throw error;
    }
    return page;
}

// 画面の大きさを指定したときの、画像の名前に付ける文字
const sizeTag = (viewport) => (viewport ? `-${viewport.width}x${viewport.height}` : '');

async function shootGame(chrome, baseUrl, game, out, viewport = null) {
    const rows = [];
    const add = (scene, note, extra = {}) => rows.push({ game, scene, note, ...extra });
    const has = (file) => existsSync(join(publicDirOf(gamesDir, game), 'js', file));
    const config = gameConfig(game);
    // 対局の進行役がないゲーム（パズル・ソリティアなど）は、始めた画面と、上の帯の数が伸びたときだけを撮る
    const solo = !has('game-controller.js');
    if (config.noStart) return [{ game, scene: '-', note: '撮れない：開始のボタンがない（layoutCheck.start が null）' }];

    const size = viewport ?? titleSizes(config.primary)[1];
    const tag = sizeTag(viewport);
    const page = await openPage(chrome, baseUrl, game, size);
    const { evaluate, waitFor, open, takeErrors, errors } = page;
    let sessionId = null;
    const shoot = async (scene, name, note, found = []) => {
        await evaluate(call(settle, 3000));
        const { rects, barTexts, boxes, seenTexts, buttonRects, icons, outer, ...measured } = await evaluate(call(measureScreen, size));
        measured.outside = barOutside(barTexts);
        measured.cut = cutTexts(boxes);
        measured.covered = barOverButtons(seenTexts, buttonRects);
        measured.hidden = await evaluate(call(measureHidden, size));
        measured.squashed = squashedButtons(icons);
        const pairs = overlapPairs(rects);
        const shown = pairs.length > 0 ? await evaluate(call(visiblePairs, pairs, size)) : [];
        measured.texts = overlapTexts(rects, pairs.filter((_, i) => shown[i]));
        const { data } = await captureScreen(chrome, sessionId);
        const image = `${game}-${name}${tag}.png`;
        writeFileSync(join(out, image), Buffer.from(data, 'base64'));
        const framed = framedTexts(outer);
        add(scene, note, { image, problems: [...found, ...describeProblems({ ...measured, framed }, size), ...takeErrors()], clipped: unframed(clippedTexts(outer), framed) });
    };
    // 開いたまま撮り、窓が閉じられるなら、閉じた盤も撮る
    const shootBoth = async (scene, name, note) => {
        await shoot(scene, name, note);
        await sleep(GUARD_MS);
        const closed = await evaluate(call(closeDialog));
        if (closed === 'closed') await shoot(`${scene}（窓を閉じた盤）`, `${name}-board`, '');
        else if (closed === 'stuck') add(scene, '窓を閉じるボタンがないので、閉じた盤は撮らない');
    };
    // ヒントを押して、知らせや印が出ているうちに撮る（すぐ消えるので、画面が落ち着くのは待たない）
    const shootHint = async () => {
        const scene = 'ヒントの直後';
        // 動きが落ち着くのを待ってから、押さなくても変わる文を先に拾っておく
        await evaluate(call(settle, 3000));
        const first = await evaluate(call(readMessages));
        await sleep(1100);
        let before = await evaluate(call(readMessages));
        const noise = changedItems(first, before);
        let toastBefore = (await evaluate(call(measureToast)))?.text;
        const marksBefore = await evaluate(call(readMarks));
        // 押せたら、押す前のボタンの文言を返す
        const press = () => evaluate(`(() => {
            const button = document.querySelector('#hint');
            if (!button || button.disabled || button.getClientRects().length === 0) return null;
            const label = button.textContent.trim();
            button.click();
            return label;
        })()`);
        const label = await press();
        if (label === null) return add(scene, '撮らない：押せるヒントのボタン（#hint）がない');
        await sleep(300);
        const labelAfter = await evaluate(`document.querySelector('#hint')?.textContent.trim() ?? ''`);
        const messages = await evaluate(call(readMessages));
        const said = `${changedText(before, messages, noise)} ${(await evaluate(call(measureToast)))?.text ?? ''}`;
        const twice = needsSecondPress(label, labelAfter, said);
        if (twice) {
            before = messages;   // 確かめの知らせは、ヒントとして数えない
            toastBefore = (await evaluate(call(measureToast)))?.text;
            await press();
            await sleep(300);
        }
        let spoken = '';
        let marks = [];
        let toast = null;
        let foundAt = 0;
        await waitFor(async () => {
            const seen = await evaluate(call(measureToast));
            toast = seen && seen.text !== toastBefore ? seen : null;   // 押す前から出ていた知らせは、数えない
            spoken ||= changedText(before, await evaluate(call(readMessages)), noise);
            const added = newMarks(marksBefore, await evaluate(call(readMarks)));
            if (added.length > marks.length) marks = added;
            if (spoken || marks.length > 0) foundAt ||= Date.now();
            // 印や読み上げだけのときは、知らせが遅れて出る分を少し待つ
            return toast || (foundAt && Date.now() - foundAt >= 600);
        }, 5000);
        const { data } = await captureScreen(chrome, sessionId);
        const image = `${game}-hint${tag}.png`;
        writeFileSync(join(out, image), Buffer.from(data, 'base64'));
        add(scene, hintNote({ toast: toast?.text, spoken, marks, twice }), { image, problems: [...(toast ? toastProblems(toast, size) : []), ...takeErrors()] });
    };
    // 途中の局面を作れないゲームは、始めたまま開いている画面を撮る
    const shootOpening = async () => {
        await sleep(1500);
        await shoot('始めた画面', 'start', '');
        await sleep(LATER_MS);
        await shoot('始めて少したった画面', 'later', '');
        await shootHint();
    };
    try {
        sessionId = page.sessionId;
        // 開始を押して、保存を読む
        await open('');
        await evaluate(call(settle, 4000));
        for (const selector of BEFORE_START[game] ?? []) {
            if (!await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(selector)}); b?.click(); return Boolean(b); })()`)) {
                add('-', `撮れない：設定のボタンが見つからない（${selector}）`);
                return rows;
            }
            await sleep(200);
        }
        if (!await waitFor(() => evaluate(clickExpr(config.selectors.start, START_WORDS)), 5000)) {
            add('-', '撮れない：開始のボタンが見つからない');
            return rows;
        }
        if (solo) {
            await sleep(1500);   // 問題を作る・札を配る間を待つ
            await shoot('始めた画面', 'start', '');
            const height = await evaluate(call(fillBar));
            if (!height) add('帯の数が伸びたとき', '撮らない：上の帯（.topbar）がない');
            else await shoot('帯の数が伸びたとき', 'long', `帯の高さ ${height.before} → ${height.after}`, Math.abs(height.after - height.before) > 1 ? ['帯の高さが変わり、盤が動く'] : []);
            return rows;
        }
        const save = await waitFor(async () => findSave(await evaluate(STORAGE_EXPR)), 6000);
        if (!save) {
            add('-', '撮れない：開始の直後に「続きから」の保存がない', { problems: takeErrors() });
            await shootOpening();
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
            await shootOpening();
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
            if (!record) {
                add('途中', `撮れない：node で終局まで進められない：${simulationNote(reason)}`);
                await shootOpening();
            }
            for (const ratio of record ? RATIOS : []) {
                const scene = `${ratio * 100}%`;
                try {
                    const plan = chooseStop(record.commands, save.data.players, ratio, game);
                    if (plan.reason) {
                        add(scene, `撮れない：${plan.reason}`);
                        if (ratio === RATIOS[0]) await shootOpening();
                        continue;
                    }
                    if (!await resume(buildSave(save.data, record.commands, plan, record.level, game))) {
                        add(scene, '撮れない：「続きから」のボタンが出ない', { problems: takeErrors() });
                        continue;
                    }
                    await waitStill();
                    const now = await count();
                    const note = now === plan.cut ? `${plan.cut}/${record.commands.length} 手` : `${plan.cut}/${record.commands.length} 手で切ったが、開いたあとの記録は ${now ?? 'なし'}`;
                    await shootBoth(scene, String(ratio * 100), note);
                    if (ratio === RATIOS[0]) await shootHint();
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
                add('結果', `撮れない：${simulationNote(reason)}`);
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
        await page.close();
    }
    return rows;
}

// ---- 場面の指定（--scenes）

const TITLE_SIZE = SIZES.small;
const HELP_MAX = 2400;      // あそびかたを1枚に収める高さの上限
const HELP_SHOTS = 3;
const FIRST_CLICKS = 12;    // 2手目まで進めるために、枠の所を押す回数の上限
const HELP_BUTTONS = ['#open-help', '[data-action="help"]', '#help-button', '#help-btn', '[data-act="help"]'];
const ONLINE_BUTTON = `(document.querySelector('#online-button, [data-online-entry]') ?? [...document.querySelectorAll('button')].find((b) => /^(オンラインで遊ぶ|オンライン対戦|オンライン|対戦|対戦する)$/.test(b.textContent.trim())))`;

async function shootTitle(page, config, { add, shot, size }) {
    await page.open('');
    await page.evaluate(call(settle, 4000));
    const start = () => page.evaluate(call(findRect, config.selectors.start, START_WORDS));
    const note = async () => (config.noStart ? '開始のボタンがないゲーム' : startNote(await start(), size));
    const closed = await note();
    const more = await page.evaluate(`Boolean(document.querySelector('details.more-settings'))`);
    await shot('タイトル', 'title', closed, { measure: size });
    if (!more) return;
    if (!await page.evaluate(call(openMore))) return add('くわしい設定', '撮らない：くわしい設定が見えていない');
    await page.evaluate(call(settle, 3000));
    const scrolls = await page.evaluate(call(scrollMore, false));
    await shot('くわしい設定を開く', 'title-open', await note());
    if (scrolls) {
        await page.evaluate(call(scrollMore, true));
        await shot('くわしい設定を開く（下まで送る）', 'title-open-bottom', await note());
    }
}

async function shootHelp(page, config, { add, shot, size }) {
    await page.open('');
    await page.evaluate(call(settle, 4000));
    const selectors = [...config.selectors.help, ...HELP_BUTTONS];
    if (!await page.waitFor(() => page.evaluate(clickExpr(selectors, '^(あそびかた|遊び方)$')), 5000)) return add('あそびかた', '撮れない：あそびかたのボタンがない');
    await page.evaluate(call(settle, 3000));
    const opened = await page.evaluate(call(openHelpPanels));
    if (!opened) return add('あそびかた', '撮れない：あそびかたの窓が見つからない', { problems: page.takeErrors() });
    // 字の大きさは、画面を縦に伸ばす前に測る
    const notes = [smallTextNote(await page.evaluate(call(helpTexts))), opened.ownTabs ? '独自のタブは、開いている1つだけ' : ''];
    let height = size.height;
    let measured = await page.evaluate(call(measureHelp));
    for (let i = 0; i < 3 && measured.rest > 1 && height < HELP_MAX; i++) {
        height = Math.min(HELP_MAX, Math.ceil(height + measured.rest * 1.15));   // 窓の高さが画面の割合で決まる分を足す
        await page.resize(size.width, height);
        await page.evaluate(call(settle, 3000));
        measured = await page.evaluate(call(measureHelp));
    }
    const shots = measured.rest > 1 ? Math.min(HELP_SHOTS, 1 + Math.ceil(measured.rest / (height * 0.7))) : 1;
    if (measured.rest > 1) notes.push(shots === HELP_SHOTS ? `長いので ${shots}枚まで（残りがあるかもしれない）` : `長いので ${shots}枚`);
    for (let i = 0; i < shots; i++) {
        if (i > 0) await page.evaluate(call(scrollHelp, i));
        await shot(i === 0 ? 'あそびかた' : `あそびかた（${i + 1}枚目）`, i === 0 ? 'help' : `help-${i + 1}`,
            i === 0 ? notes.filter(Boolean).join('、') : '', { clip: measured.clip });
    }
}

async function shootLobby(page, config, { add, shot, size }, wsUrl) {
    await page.open(`?server=${encodeURIComponent(wsUrl)}`);
    await page.evaluate(call(settle, 4000));
    if (!await page.waitFor(() => page.evaluate(`(() => { const b = ${ONLINE_BUTTON}; if (!b || b.getClientRects().length === 0) return false; b.click(); return true; })()`), 5000)) {
        return add('ロビー', '撮れない：オンラインの入口のボタンがない', { problems: page.takeErrors() });
    }
    const ready = await page.waitFor(() => page.evaluate(`(() => { const lobby = document.querySelector('.netplay-lobby'); return Boolean(lobby && !lobby.hidden); })()`), 8000);
    if (ready) {
        await page.evaluate(`(() => {
            const name = document.querySelector('.netplay-lobby [data-ref=name]');
            if (name) name.value = 'あお';
            document.querySelector('.netplay-lobby [data-act=create]')?.click();
        })()`);
    }
    const made = ready && await page.waitFor(() => page.evaluate(`window.__app?.online?.controller?.lobby?.status === 'lobby'`), 10000);
    await shot('ロビー', 'lobby', made ? '' : '部屋を作れなかったので、止まった画面', { measure: size });
}

async function shootFirst(page, config, { add, shot, size }, game) {
    await page.open('');
    await page.evaluate(call(settle, 4000));
    if (!await page.waitFor(() => page.evaluate(clickExpr(config.selectors.start, START_WORDS)), 5000)) return add('はじめの案内', '撮れない：開始のボタンが見つからない');
    const guide = () => page.evaluate(call(measureGuide));
    const step = () => page.evaluate(`(() => { const r = JSON.parse(localStorage.getItem(${JSON.stringify(`${game}.firstSteps`)}) ?? 'null'); return r === 'done' ? 99 : r?.step ?? 0; })()`);
    const record = async (scene, name, extra) => {
        await page.evaluate(call(settle, 3000));
        const now = await guide();
        const note = now ? [ringNote(now.ring, now.under, size), boardNote(now.board, size), now.text] : ['案内の欄と枠が出ていない'];
        await shot(scene, name, [...note, extra].filter(Boolean).join('、'));
    };
    await page.waitFor(guide, 20000);
    await record('案内（最初）', 'first-1');
    for (let i = 0; i < FIRST_CLICKS && await step() === 0; i++) {
        const now = await page.waitFor(guide, 10000);
        if (!now) break;
        await page.click(now.x, now.y);
        await sleep(800);
    }
    const advanced = await step() > 0;
    if (advanced) await page.waitFor(guide, 45000);   // CPU の番が終わるのを待つ
    await record('案内（2手目）', 'first-2', advanced ? '' : '枠の所を押しても、2手目に進まなかった');
}

export async function shootScreens(page, steps, { add, shot, size }) {
    await page.open('');
    await page.evaluate(call(settle, 4000));
    // 撮れなかった場面の名前。続きの場面（restart のない場面）は前の画面が作れないので、次の restart まで飛ばす
    let broken = null;
    for (const { scene, name, click, restart = false, wait = 5000, store = {}, hash = '', scroll = null, hold = null, freeze = null, expect = null, busy = null, run = null, tap = null } of steps) {
        if (broken && !restart) {
            add(scene, `撮れない：「${broken}」が撮れなかったので飛ばした`);
            continue;
        }
        broken = null;
        page.renew(GAME_TIMEOUT + wait);   // 場面が増えても、あとの場面が時間切れにならないように、場面ごとに数え直す
        if (restart) {   // タイトルから開き直す（store があれば、先に保存へ入れる）
            for (const [key, value] of Object.entries(store)) await page.evaluate(`localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify(value))})`);
            await page.open('');
            await page.evaluate(call(settle, 4000));
        }
        if (hash) await page.evaluate(`location.hash = ${JSON.stringify(hash)}`);   // 共有リンクを開いたところから始める
        if (hold) {   // 押す前に入れる。演出が出たら、タイマーを止める
            await page.evaluate(call(holdTimers));
            await page.evaluate(call(watchReveal, hold));
        }
        await page.motion(Boolean(freeze));   // 画面は「動きを減らす」で開くので、動きを撮る場面だけ外す
        if (freeze) await page.evaluate(call(holdTimers));   // 止めたあと、時間が来たタイマーに片付けさせない
        if (run) await page.evaluate(run);
        for (const selector of [click].flat()) {
            if (!await page.waitFor(() => page.evaluate(call(clickShown, selector)), wait)) {
                await shot(scene, `${name}-missing`, `撮れない：${selector} が見えていない`);   // 原因を見分けられるよう、そのときの画面を残す
                broken = scene;
                break;
            }
            await sleep(GUARD_MS);
        }
        if (broken) continue;
        // 出るはずのもの（後から読む画面など）が出なければ、そのときの画面を撮って問題にする
        if (expect && !await page.waitFor(() => page.evaluate(call(expectShown, expect, busy)), wait)) {
            await shot(scene, `${name}-missing`, '', { found: [`${expect} が出ない（${wait / 1000} 秒待った）`] });
            continue;
        }
        if (scroll) await page.evaluate(call(scrollToElement, scroll, 'center'));
        let motion = null;
        if (freeze) {   // 絵が届いてから押し、動きを決まった時刻で止める
            await page.evaluate(call(settle, 4000));
            if (!await page.waitFor(async () => { motion = await page.evaluate(call(freezeMotion, freeze)); return Boolean(motion); }, wait)) {
                await shot(scene, `${name}-missing`, `撮れない：${freeze.press} が見えていない`);
                broken = scene;   // タイマーを止めたままなので、続きは撮れない
                continue;
            }
            await sleep(GUARD_MS);
        } else if (hold) {   // タイマーを止めている間は settle が終わらないので、出始めの動きだけ待つ
            if (!await page.waitFor(() => page.evaluate('Boolean(window.__shotReveal)'), wait)) {
                await shot(scene, `${name}-missing`, `撮れない：${hold} に演出が出ない`);
                broken = scene;
                continue;
            }
            await sleep(400);
        } else await page.evaluate(call(settle, 3000));
        const found = tap ? tapProblems(await page.evaluate(call(measureTargets, tap))) : [];
        // 動きの途中は、札が重なって見えるのが当たり前なので、画面は測らない
        if (motion) await shot(scene, name, motionNote(motion), { found: motionProblems(motion) });
        else await shot(scene, name, '', { measure: size, found });
        if (hold || freeze) await page.evaluate('window.__shotRelease()');
    }
}

// lobby の対戦サーバー（保存先はメモリ）。必要になったときに1つだけ立てる（scripts/online-e2e.mjs と同じ作り）
async function startLobbyServer() {
    const [{ startMultiDevServer }, { loadDefinition }, { freePorts, CUSTOM_LOBBY }] = await Promise.all([
        import('netplay-kit/server/dev-server.js'), import('./dev-online.mjs'), import('./online-e2e.mjs')
    ]);
    const [port] = await freePorts(1);
    const dev = startMultiDevServer({ load: loadDefinition, port, log: () => {} });
    await new Promise((r) => dev.server.once('listening', r));
    return { url: `ws://localhost:${port}`, custom: CUSTOM_LOBBY };
}

// 途中の局面から対局を進めて、演出が出た瞬間を撮る
async function shootReveal(page, config, { add, shot }, game) {
    const selector = REVEAL_SELECTORS[game] ?? REVEAL_SELECTOR;
    const none = (note) => add('演出', note, { problems: page.takeErrors() });
    await page.open('');
    await page.evaluate(call(settle, 4000));
    if (!await page.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)) return none(`撮らない：演出の要素（${selector}）がない`);
    for (const button of BEFORE_START[game] ?? []) await page.evaluate(`document.querySelector(${JSON.stringify(button)})?.click()`);
    if (!await page.waitFor(() => page.evaluate(clickExpr(config.selectors.start, START_WORDS)), 5000)) return none('撮れない：開始のボタンが見つからない');
    // 途中の局面から始める。作れなければ、始めたところから進める
    let note = '始めた所から';
    const save = await page.waitFor(async () => findSave(await page.evaluate(STORAGE_EXPR)), 6000);
    if (save && !config.hints.endSpectate) {
        for (const level of LEVELS) {
            const { commands, error } = await simulate(game, save.data, level);
            if (error) continue;
            const plan = chooseStop(commands, save.data.players, 0.3, game);
            if (plan.reason) break;
            await page.open('__blank__');
            await page.evaluate(`localStorage.setItem(${JSON.stringify(save.key)}, ${JSON.stringify(JSON.stringify(buildSave(save.data, commands, plan, REVEAL_LEVEL, game)))})`);
            await page.open('');
            if (!await page.waitFor(() => page.evaluate(clickExpr(RESUME, '続きから')), 5000)) return none('撮れない：「続きから」のボタンが出ない');
            note = `${plan.cut} 手目から`;
            break;
        }
    }
    await page.evaluate(call(watchReveal, selector));
    if (externalImages) await sleep(3000);   // 公式の絵の読み込みを待つ
    const taken = [];
    const counts = {};
    let moves = 0;
    let reason = '時間切れ';
    page.renew(GAME_TIMEOUT * 2);   // 対局を進める時間（下の end）と、撮る時間
    const end = Date.now() + GAME_TIMEOUT;
    while (taken.length < Object.keys(REVEAL_KINDS).length && Date.now() < end) {
        const seen = await page.evaluate('window.__shotReveal ?? null');
        if (!seen) {
            if (await page.evaluate("window.__app?.view?.phase === 'end'")) {   // 終局したら、もう出ない
                reason = '終局';
                break;
            }
            if (await page.evaluate(call(playHint, selector))) {
                moves++;
                await sleep(100);
            } else await sleep(200);
            continue;
        }
        counts[revealLabel(seen)] = (counts[revealLabel(seen)] ?? 0) + 1;
        const kind = revealKind(seen, taken);
        if (kind) {
            await sleep(400);   // 出し始めの動きが終わるのを待つ（タイマーは止めてある）
            taken.push(kind);
            await shot(`演出：${REVEAL_KINDS[kind]}`, `reveal-${kind.replace(':', '-')}`, note);
        }
        await page.evaluate('window.__shotRelease()');
    }
    const missed = Object.keys(REVEAL_KINDS).filter((kind) => !taken.includes(kind));
    if (missed.length > 0) add('演出', `撮れなかった種類：${missed.map((kind) => REVEAL_KINDS[kind]).join('・')}（${revealSummary({ moves, seen: counts, reason })}）`, { problems: page.takeErrors() });
}

// 仮の時計を進め、決まった押し方をくり返して、結果が出るまで待つ。出たら true
async function playUntilLost(chrome, page, game) {
    const input = loseInput(game);
    const deadline = Date.now() + LOSE_LIMIT_MS;
    const over = () => page.evaluate(visibleExpr(FINAL));
    // 結果が出たか、時間が尽きたら、途中でやめる
    const advance = async (ms) => {
        for (let rest = ms; rest > 0 && Date.now() < deadline; rest -= LOSE_CHUNK_MS) {
            await page.evaluate(`window.__clock.advance(${Math.min(rest, LOSE_CHUNK_MS)})`);
            if (await over()) return true;
        }
        return Boolean(await over());
    };
    const mouse = (type, point) => chrome.cdp('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 }, page.sessionId);
    while (Date.now() < deadline) {
        const rect = input && await page.evaluate(`(() => {
            const el = document.querySelector(${JSON.stringify(input.target)});
            if (!el || el.getClientRects().length === 0) return null;
            const { left, top, width, height } = el.getBoundingClientRect();
            return { left, top, width, height };
        })()`);
        if (!rect) {
            if (await advance(LOSE_CHUNK_MS)) return true;
            continue;
        }
        const point = pointIn(rect, input.at);
        await mouse('mouseMoved', point);
        await mouse('mousePressed', point);
        const done = await advance(input.hold);
        await mouse('mouseReleased', point);
        if (done || await advance(input.gap)) return true;
    }
    return false;
}

async function shootLose(chrome, page, config, { add, shot, size }, game) {
    await page.open('');
    await page.evaluate(call(settle, 4000));
    if (!await page.waitFor(() => page.evaluate(clickExpr(config.selectors.start, START_WORDS)), 5000)) return add('負けた結果', '撮れない：開始のボタンが見つからない');
    await sleep(GUARD_MS);
    const lost = await playUntilLost(chrome, page, game);
    if (lost) {
        await page.evaluate('window.__clock.advance(1500)');   // 窓の動きと、遅れて出る理由を待つ
        await page.evaluate(call(settle, 3000));
    }
    await shot('負けた結果', 'lose', lost ? '' : `結果まで進まなかった（早回し ${LOSE_LIMIT_MS / 1000} 秒）`, { measure: size });
}

async function shootScenes(chrome, baseUrl, game, out, scenes, lobbyServer, viewport = null) {
    const rows = [];
    const config = gameConfig(game);
    const add = (scene, note, extra = {}) => rows.push({ game, scene, note, ...extra });
    const size = viewport ?? titleSizes(config.primary)[1];
    const titleSize = viewport ?? TITLE_SIZE;
    const tag = sizeTag(viewport);
    const run = async (label, pageSize, work, before = null) => {
        let page = null;
        try {
            page = await openPage(chrome, baseUrl, game, pageSize);
            if (before) await before(page);
            const shot = async (scene, name, note, { measure = null, clip = null, found = [] } = {}) => {
                const problems = [...found];
                let clipped = [];
                if (measure) {
                    const { rects, barTexts, boxes, seenTexts, buttonRects, icons, outer, ...measured } = await page.evaluate(call(measureScreen, measure));
                    measured.framed = framedTexts(outer);
                    clipped = unframed(clippedTexts(outer), measured.framed);
                    measured.outside = barOutside(barTexts);
                    measured.cut = cutTexts(boxes);
                    measured.covered = barOverButtons(seenTexts, buttonRects);
                    measured.hidden = await page.evaluate(call(measureHidden, measure));
                    measured.squashed = squashedButtons(icons);
                    const pairs = overlapPairs(rects);
                    const seen = pairs.length > 0 ? await page.evaluate(call(visiblePairs, pairs, measure)) : [];
                    measured.texts = overlapTexts(rects, pairs.filter((_, i) => seen[i]));
                    problems.push(...describeProblems(measured, measure));
                }
                const image = `${game}-${name}${tag}.png`;
                if (externalImages && !clip && /^(reveal|motion)-/.test(name)) {
                    const { data } = await captureScreen(chrome, page.sessionId);
                    writeFileSync(join(out, image), Buffer.from(data, 'base64'));
                } else await page.capture(join(out, image), clip);
                add(scene, note, { image, problems: [...problems, ...page.takeErrors()], clipped });
            };
            await work(page, { add, shot, size: pageSize });
        } catch (error) {
            add(label, `撮れない：${error.message.split('\n')[0]}`, { problems: page?.takeErrors() });
        } finally {
            await page?.close();
        }
    };
    if (scenes.includes('title')) await run('タイトル', titleSize, (page, tools) => shootTitle(page, config, tools));
    if (scenes.includes('help')) await run('あそびかた', titleSize, (page, tools) => shootHelp(page, config, tools));
    if (scenes.includes('lobby') && existsSync(join(gamesDir, game, 'server', 'src', 'game-definition.js'))) {
        const server = await lobbyServer();
        if (server.custom.includes(game)) add('ロビー', '撮らない：ロビーが独自の画面');
        else await run('ロビー', size, (page, tools) => shootLobby(page, config, tools, server.url));
    }
    if (scenes.includes('first') && existsSync(join(publicDirOf(gamesDir, game), 'js', 'first-steps.js'))) {
        await run('はじめの案内', size, (page, tools) => shootFirst(page, config, tools, game));
    }
    if (scenes.includes('screens') && SCREENS[game]) await run('そのゲームだけの画面', size, (page, tools) => shootScreens(page, SCREENS[game], tools));
    if (scenes.includes('play')) rows.push(...await shootGame(chrome, baseUrl, game, out, viewport));
    if (scenes.includes('lose')) {
        if (config.noStart) add('負けた結果', '撮れない：開始のボタンがない（layoutCheck.start が null）');
        else if (existsSync(join(publicDirOf(gamesDir, game), 'js', 'game-controller.js'))) add('負けた結果', '撮らない：CPU に打たせられるゲームは、play の場面で終局を撮る');
        else await run('負けた結果', size, (page, tools) => shootLose(chrome, page, config, tools, game),
            (page) => chrome.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(${fakeClock.toString()})(window)` }, page.sessionId));
    }
    if (scenes.includes('reveal')) {
        await run('演出', size, (page, tools) => shootReveal(page, config, tools, game),
            (page) => chrome.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(${holdTimers.toString()})()` }, page.sessionId));
    }
    return rows;
}

// ---- 入口のページ（games の指定が portal）

// 要素を画面の上端（block が center なら中央）へ送る。見えていなければ false
function scrollToElement(selector, block) {
    const el = document.querySelector(selector);
    if (!el || el.getClientRects().length === 0) return false;
    el.scrollIntoView({ block, behavior: 'instant' });
    return true;
}

// 見えていて、busy の文言（調べている途中など）が消えていれば true
function expectShown(selector, busy) {
    return [...document.querySelectorAll(selector)].some((e) => e.getClientRects().length > 0 && !(busy && e.textContent.includes(busy)));
}

// 見えている押す所の大きさ
function measureTargets(selector) {
    return [...document.querySelectorAll(selector)].filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden')
        .map((el) => {
            const { width, height } = el.getBoundingClientRect();
            return { label: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 12) || el.id, width, height };
        });
}

// 見えている最初の要素を押す。なければ false
function clickShown(selector) {
    const el = [...document.querySelectorAll(selector)].find((e) => e.getClientRects().length > 0 && !e.disabled);
    el?.click();
    return Boolean(el);
}

function typeSearch(word) {
    const input = document.querySelector('#q');
    input.value = word;
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function shootPortal(chrome, baseUrl, out) {
    const rows = [];
    const add = (scene, note, extra = {}) => rows.push({ game: PORTAL, scene, note, ...extra });
    // 場面ごとに、保存のない新しいページで開く
    const run = async (label, size, work) => {
        let page = null;
        try {
            page = await openPage(chrome, baseUrl, PORTAL, size);
            await page.open('');
            // page.js は読み込みの最後で #filters を出す
            if (!await page.waitFor(() => page.evaluate(`document.querySelector('#filters')?.hidden === false`), 10000)) {
                return add(label, '撮れない：検索の欄が出ない（page.js が途中で止まった可能性）', { problems: page.takeErrors() });
            }
            const settled = () => page.evaluate(call(settle, 3000));
            await settled();
            const shot = async (scene, name, note = '') => {
                await settled();
                const viewport = { width: size.width, height: size.height, pageScrolls: true };
                const { rects, barTexts, boxes, seenTexts, buttonRects, icons, ...measured } = await page.evaluate(call(measureScreen, viewport));
                // 上の帯の判定はゲームの画面の作りに合わせたものなので、ここでは使わない
                const pairs = overlapPairs(rects);
                const seen = pairs.length > 0 ? await page.evaluate(call(visiblePairs, pairs, viewport)) : [];
                measured.texts = overlapTexts(rects, pairs.filter((_, i) => seen[i]));
                measured.hidden = await page.evaluate(call(measureHidden, viewport));
                const problems = [...describeProblems(measured, viewport), ...cardProblems(await page.evaluate(call(measureCards)))];
                const small = smallTextSummary(await page.evaluate(call(measureSmallText, SMALL_TEXT_PX)));
                const image = `${PORTAL}-${name}.png`;
                await page.capture(join(out, image));
                add(scene, [note, screenSmallNote(small, SMALL_TEXT_PX)].filter(Boolean).join('、'), { image, problems: [...problems, ...page.takeErrors()] });
            };
            const press = async (selector) => {
                if (await page.waitFor(() => page.evaluate(call(clickShown, selector)), 5000)) return true;
                add(label, `撮れない：押す場所がない（${selector}）`, { problems: page.takeErrors() });
                return false;
            };
            const scroll = (selector, block = 'start') => page.evaluate(call(scrollToElement, selector, block));
            await work(page, { shot, press, scroll });
        } catch (error) {
            add(label, `撮れない：${error.message.split('\n')[0]}`, { problems: page?.takeErrors() });
        } finally {
            await page?.close();
        }
    };

    const phone = SIZES.small;
    await run('開いた直後', phone, (page, { shot }) => shot('開いた直後', 'open'));
    await run('一覧', phone, async (page, { shot, scroll }) => {
        await scroll('#results');
        await shot('下へ送った一覧', 'list');
    });
    await run('細かい分類', phone, async (page, { shot, press, scroll }) => {
        if (!await press('#filter-toggle') || !await press('#filters button[data-key="genre"][data-value="カードゲーム"]')) return;
        const shown = await scroll('#sub-group', 'center');
        await shot('カードゲームで絞る（細かい分類）', 'sub', shown ? '' : '細かい分類が出ていない');
    });
    await run('詳しい表示', phone, async (page, { shot, press, scroll }) => {
        await scroll('#results');
        if (!await press('#games li:not([hidden]) button.info')) return;
        const loaded = await page.waitFor(() => page.evaluate(`(() => { const t = document.querySelector('#info-desc')?.textContent ?? ''; return t !== '' && !t.includes('読み込んでいます'); })()`), 5000);
        await shot('「?」の詳しい表示', 'info', loaded ? '' : '説明が読み込めていない');
    });
    await run('検索', phone, async (page, { shot }) => {
        await page.evaluate(call(typeSearch, '麻雀'));
        await sleep(800);   // 検索で使う説明の文と別名を読む間を待つ
        await shot('検索「麻雀」', 'search', await page.evaluate(`document.querySelector('#count').textContent`));
    });
    await run('設定', phone, async (page, { shot, press, scroll }) => {
        if (!await press('#settings-open')) return;
        await shot('設定', 'settings');
        const shown = await scroll('#backup-section');
        await shot('設定（記録の引っ越し）', 'settings-backup', shown ? '' : '「記録の引っ越し」が出ていない');
    });
    await run('広い画面の一覧', SIZES.desktop, async (page, { shot, scroll }) => {
        await scroll('#results');
        await shot('一覧（1280×800）', 'list-wide');
    });
    return rows;
}

// 撮った画像を縮めて並べ、一覧の画像にする（sheet.png。高さの上限を超える分は sheet-2.png 以降）
async function writeSheets(chrome, rows, out) {
    const shots = rows.filter((r) => r.image);
    if (shots.length === 0) return;
    const { browserContextId } = await chrome.cdp('Target.createBrowserContext', { disposeOnDetach: true });
    const html = join(out, 'sheet.html');
    try {
        const { targetId } = await chrome.cdp('Target.createTarget', { url: 'about:blank', browserContextId });
        const { sessionId } = await chrome.cdp('Target.attachToTarget', { targetId, flatten: true });
        const escape = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
        const { columns, width, height, label, gap } = SHEET;
        for (const [index, sheet] of sheetPages(shots.length).entries()) {
            writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>
body{margin:0;padding:${gap}px;background:#777;display:grid;grid-template-columns:repeat(${columns},${width}px);gap:${gap}px;font:10px/15px sans-serif}
figure{margin:0;width:${width}px;height:${height + label}px;background:#fff;overflow:hidden}
figcaption{height:${label}px;overflow:hidden;word-break:break-all}
img{display:block;width:${width}px;height:${height}px;object-fit:contain;object-position:top;background:#444}</style>
${shots.slice(sheet.start, sheet.end).map((r) => `<figure><figcaption>${escape(`${r.game} ${r.scene}`)}</figcaption><img src="${encodeURIComponent(r.image)}"></figure>`).join('')}`);
            await chrome.cdp('Emulation.setDeviceMetricsOverride', { width: sheet.width, height: sheet.height, deviceScaleFactor: 1, mobile: false }, sessionId);
            await chrome.cdp('Page.navigate', { url: pathToFileURL(html).href }, sessionId);
            await sleep(500);
            await chrome.cdp('Runtime.evaluate', { expression: 'Promise.all([...document.images].map((i) => i.decode().catch(() => {})))', awaitPromise: true }, sessionId);
            const { data } = await captureScreen(chrome, sessionId);
            writeFileSync(join(out, index === 0 ? 'sheet.png' : `sheet-${index + 1}.png`), Buffer.from(data, 'base64'));
        }
    } finally {
        rmSync(html, { force: true });
        await chrome.cdp('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
    }
}

async function main() {
    const options = parseShotArgs(process.argv.slice(2), listGames(gamesDir));
    externalImages = Boolean(options.images);
    const out = resolve(options.out ?? mkdtempSync(join(tmpdir(), 'asobiba-play-shots-')));
    mkdirSync(out, { recursive: true });
    const site = options.site ? resolve(options.site) : null;
    if (options.games.includes(PORTAL) && !existsSync(join(site, 'index.html'))) throw new Error(`${options.site} に index.html がありません（先に node scripts/build-site.mjs）`);
    const server = await startStaticServer((pathname) => resolveFile(pathname, site));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const rows = [];
    const write = () => writeFileSync(join(out, 'results.md'), `${formatShots(rows)}\n`);
    let chrome = null;
    let lobby = null;
    const lobbyServer = () => (lobby ??= startLobbyServer());
    try {
        chrome = await startChrome();
        for (const game of options.games) {
            try {
                if (game === PORTAL) rows.push(...await shootPortal(chrome, baseUrl, out));
                else {
                    for (const viewport of options.sizes ?? [null]) {
                        const shot = await (options.scenes
                            ? shootScenes(chrome, baseUrl, game, out, options.scenes, lobbyServer, viewport)
                            : shootGame(chrome, baseUrl, game, out, viewport));
                        rows.push(...viewport ? shot.map((row) => ({ ...row, scene: `${row.scene}（${viewport.width}x${viewport.height}）` })) : shot);
                        write();
                    }
                }
            } catch (error) {
                rows.push({ game, scene: '-', note: `撮れない：${error.message.split('\n')[0]}` });
            }
            write();   // 時間切れで打ち切られても、撮れた分の表が残るように
            console.log(`${game} 完了`);
        }
        if (options.scenes) await writeSheets(chrome, rows, out).catch((error) => console.error(`一覧の画像を作れない：${error.message}`));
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
