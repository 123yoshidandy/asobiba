// オンラインの通し試験の観戦役（scripts/online-e2e.mjs --spectate）：3つ目の画面が一覧から観戦で入り、
// 対局の画面・「観戦中」の札・札と押せる所の重なり・手が進むと進むこと・終局で札が消えることを確かめる。
// 390×844・360×640・667×375 で、画面を開き直さずに大きさを変えて撮る
import { join } from 'node:path';

export const WATCH_SIZES = [[390, 844], [360, 640], [667, 375]];
const SETTLE_MS = 800; // 大きさを変えたあと、画面が作り直るまで
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ページの中で調べる：札が見えるか、札に重なる押せる所（相手の要素と、重なりの幅×高さ）
const BADGE = `(() => {
    const badge = document.querySelector('.netplay-watching');
    if (!badge) return { shown: false, overlaps: [] };
    const b = badge.getBoundingClientRect();
    const shown = !badge.hidden && b.width > 0 && b.height > 0 && b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight;
    if (!shown) return { shown, overlaps: [] };
    const overlaps = [];
    for (const el of document.body.querySelectorAll('*')) {
        if (el === badge) continue;
        const style = getComputedStyle(el);
        const pressable = el.matches('button, a[href], input, select, textarea, summary, [role=button], [data-act], [data-command]')
            || (style.cursor === 'pointer' && getComputedStyle(el.parentElement).cursor !== 'pointer');
        if (!pressable || style.visibility === 'hidden' || style.pointerEvents === 'none') continue;
        const r = el.getBoundingClientRect();
        const left = Math.max(r.left, b.left), right = Math.min(r.right, b.right);
        const top = Math.max(r.top, b.top), bottom = Math.min(r.bottom, b.bottom);
        if (right - left < 0.5 || bottom - top < 0.5) continue;
        const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
        if (!hit || !(el === hit || el.contains(hit))) continue; // ほかの物の下に隠れている
        const name = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + [...el.classList].map((c) => '.' + c).join('');
        const text = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 12);
        overlaps.push(name + '「' + text + '」' + Math.round(right - left) + '×' + Math.round(bottom - top) + 'px');
    }
    return { shown, overlaps };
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
                const { shown, overlaps } = await page.eval(BADGE);
                check.ok(`観戦 ${size}: 「観戦中」の札が見える`, shown);
                check.ok(`観戦 ${size}: 札が押せる所と重ならない`, overlaps.length === 0, overlaps.slice(0, 5).join('・'));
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
