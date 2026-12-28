// オンラインの通し試験の観戦役（scripts/online-e2e.mjs --spectate）：3つ目の画面が一覧から観戦で入り、
// 対局の画面・「観戦中」の札・札と押せる所の重なり・手が進むと進むこと・終局で札が消えることを確かめる。
// 390×844・360×640・667×375 で、画面を開き直さずに大きさを変えて撮る
import { join } from 'node:path';

export const WATCH_SIZES = [[390, 844], [360, 640], [667, 375]];
const SETTLE_MS = 800; // 大きさを変えたあと、画面が作り直るまで
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 2つの四角の重なりの大きさ。0.5px 未満は重なりに数えない（ページの中でも、この関数の文字をそのまま使う）
export function overlapSize(a, b) {
    const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return width < 0.5 || height < 0.5 ? null : { width, height };
}

// ページの中で調べる：札が見えるか、札に重なる押せる所（相手の要素と、重なりの幅×高さ）。
// overlaps は絵や文字に重なるもの、areaOnly は押せる範囲（透明な余白）だけに重なるもの。
// 札は pointer-events: none で、押す操作は下へ通るので、範囲だけの重なりは不合格にしない
const BADGE = `(() => {
    const overlapSize = ${overlapSize};
    // 押せる要素の中の、絵（svg・img・canvas）と文字の実際の四角。入力欄は、全体を中身とみなす
    const contents = (el) => {
        if (el.matches('input, select, textarea, svg, img, canvas')) return [el.getBoundingClientRect()];
        const rects = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const owner = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
            const style = getComputedStyle(owner);
            if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
            if (node.nodeType === Node.TEXT_NODE) {
                if (!node.textContent.trim()) continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                rects.push(...range.getClientRects());
            } else if (node.matches('svg, img, canvas')) rects.push(node.getBoundingClientRect());
        }
        return rects;
    };
    const badge = document.querySelector('.netplay-watching');
    if (!badge) return { shown: false, overlaps: [], areaOnly: [] };
    const b = badge.getBoundingClientRect();
    const shown = !badge.hidden && b.width > 0 && b.height > 0 && b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight;
    if (!shown) return { shown, overlaps: [], areaOnly: [] };
    const overlaps = [];
    const areaOnly = [];
    for (const el of document.body.querySelectorAll('*')) {
        if (el === badge) continue;
        const style = getComputedStyle(el);
        const pressable = el.matches('button, a[href], input, select, textarea, summary, [role=button], [data-act], [data-command]')
            || (style.cursor === 'pointer' && getComputedStyle(el.parentElement).cursor !== 'pointer');
        if (!pressable || style.visibility === 'hidden' || style.pointerEvents === 'none') continue;
        const r = el.getBoundingClientRect();
        const area = overlapSize(r, b);
        if (!area) continue;
        const hit = document.elementFromPoint((Math.max(r.left, b.left) + Math.min(r.right, b.right)) / 2, (Math.max(r.top, b.top) + Math.min(r.bottom, b.bottom)) / 2);
        if (!hit || !(el === hit || el.contains(hit))) continue; // ほかの物の下に隠れている
        const name = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + [...el.classList].map((c) => '.' + c).join('');
        const text = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 12);
        const drawn = contents(el).map((rect) => overlapSize(rect, b)).find(Boolean);
        const size = drawn ?? area;
        (drawn ? overlaps : areaOnly).push(name + '「' + text + '」' + Math.round(size.width) + '×' + Math.round(size.height) + 'px');
    }
    return { shown, overlaps, areaOnly };
})()`;

export async function createWatcher({ game, check, shotDir, viewport, open, shoot, onlineButton, hostName, boardDrawn }) {
    const page = await open();
    const view = () => page.eval('JSON.stringify(window.__app.online.controller?.view ?? null)');
    let joinedView = null;
    let inspected = false;

    const resize = (width, height) => page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });

    return {
        page,
        // 入口の一覧から、対戦中の部屋を観戦で入る
        async join() {
            await page.eval(`${onlineButton}.click(); true`);
            await page.waitFor(`!document.querySelector('.netplay-lobby').hidden`);
            await page.eval(`document.querySelector('.netplay-lobby [data-ref=name]').value = 'みるひと'; true`);
            const button = `[...document.querySelectorAll('.netplay-lobby [data-ref=watch-rooms] button')].find(el => el.textContent.includes(${JSON.stringify(`${hostName} の部屋`)}))`;
            await page.waitFor(`Boolean(${button})`);
            await page.eval(`${button}.click(); true`);
            await page.waitFor(`window.__app.online.mode === 'playing' && !!window.__app.online.controller.view && document.querySelector('.netplay-lobby').hidden`);
            joinedView = await view();
            check.ok('観戦: 一覧から入り、対局の画面が出る', await page.eval(`window.__app.online.controller.lobby.spectator === true && ${boardDrawn}`));
        },

        // 対局中の画面：3つの大きさで、札が見えて押せる所と重ならないことを確かめて撮る
        async inspect() {
            if (inspected) return;
            inspected = true;
            for (const [width, height] of WATCH_SIZES) {
                const size = `${width}×${height}`;
                await resize(width, height);
                await wait(SETTLE_MS);
                const { shown, overlaps, areaOnly } = await page.eval(BADGE);
                check.ok(`観戦 ${size}: 「観戦中」の札が見える`, shown);
                check.ok(`観戦 ${size}: 札が押せる所の絵や文字と重ならない`, overlaps.length === 0, overlaps.slice(0, 5).join('・'));
                if (areaOnly.length) console.log(`参考 観戦 ${size}: 札が押せる範囲だけに重なる：${areaOnly.slice(0, 5).join('・')}`);
                await shoot(page, join(shotDir, `${game}-watch-${width}x${height}.png`));
            }
            await resize(viewport.width, viewport.height);
        },

        // 打ち終えたあと：観戦の画面も進んでいること、終局なら札が消えていること
        async finish(room) {
            await page.waitFor(`window.__app.online.controller.net.lastVersion >= ${room.version}`);
            check.ok('観戦: 手が進むと、観戦の画面も進む', await view() !== joinedView);
            if (room.status === 'playing') {
                await this.inspect();
            } else {
                await page.waitFor(`window.__app.online.controller.lobby.status !== 'playing'`);
                check.ok('観戦: 終局では札が消える', await page.eval(`document.querySelector('.netplay-watching')?.hidden !== false`));
                await shoot(page, join(shotDir, `${game}-watch-ended.png`));
                if (!inspected) console.log('観戦: 対局中の画面を確かめる前に終わりました');
            }
        }
    };
}
