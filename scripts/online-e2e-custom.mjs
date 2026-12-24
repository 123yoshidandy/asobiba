// 入口とロビーが独自の画面の3本（mine-blocks・panel-de-pon・wordle）の、オンライン対戦の通し試験（ほかのゲームは online-e2e.mjs）
// 使い方: node scripts/online-e2e-custom.mjs [ゲーム…] [--shots <フォルダ>]（ゲームを省くと3本とも）
// - ヘッドレス Chrome の2ページ（A は localhost、B は 127.0.0.1）で、部屋を作る → 一覧から入る → 始める → A が勝つ → 両方の記録
//   → もう一度 → B が読み込み直して部屋に戻る → A が部屋を出る → B に伝わる、を通す
// - 部屋の本当の状態は手元のサーバーの保存先で、見え方は画面の要素で確かめる。NG があれば終了コード1
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { launchChrome, createChecklist } from 'netplay-kit/tools/chrome.mjs';
import { startMultiDevServer } from 'netplay-kit/server/dev-server.js';
import { CUSTOM_LOBBY, NO_THROTTLE, freePorts, publicDirOf, viewportOf } from './online-e2e.mjs';
import { loadDefinition } from './dev-online.mjs';
import { fileIn, startStaticServer } from './lib/static-server.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const visible = (selector) => `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility === 'visible'; })()`;
const click = async (page, selector) => {
    await page.waitFor(`${visible(selector)} && !document.querySelector(${JSON.stringify(selector)}).disabled`);
    await page.eval(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
};
const type = (page, selector, value) => page.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);

// ワードルの盤に1語を打つ。濁音・半濁音・小さい字は、元の字のあとに切り替えのキーを押す
const typeWord = (page, word) => page.eval(`(() => {
    const { state } = window.__app;
    const key = (k) => [...document.querySelectorAll('#keyboard .key')].find((el) => el.dataset.key === k);
    const bases = [...document.querySelectorAll('#keyboard .key[data-kana]')].map((el) => el.dataset.key);
    for (const ch of ${JSON.stringify([...word])}) {
        if (key(ch)) { key(ch).click(); continue; }
        const row = state.currentRow;
        const col = state.currentCol;
        const found = bases.some((base) => {
            key(base).click();
            for (let i = 0; i < 2; i++) {
                key('MODIFIER').click();
                if (state.grid[row][col] === ch) return true;
            }
            key('BACKSPACE').click();
            return false;
        });
        if (!found) return false;
    }
    key('ENTER').click();
    return true;
})()`);

// ゲームごとの操作。room() は、手元のサーバーに保存された部屋
export const GAMES = {
    wordle: {
        ready: 'window.__app && window.__app.online',
        open: '#online-button', name: '#online-name', create: '#online-create', rooms: '#online-rooms button', lobby: '#online-room', start: '#online-start',
        playing: `document.body.classList.contains('is-online') && document.querySelector('#online-modal').classList.contains('hidden')`,
        async finish(a, b, room) {
            const { ANSWER_WORDS } = await import('../games/wordle/public/js/words.js');
            const { secret } = room().game;
            const other = ANSWER_WORDS.find((word) => word !== secret && word.length === secret.length);
            if (!await typeWord(b, other) || !await typeWord(a, secret)) throw new Error('答えを打てない');
        },
        result: (win) => `${visible('#online-result')} && document.querySelector('#online-result').textContent.includes(${JSON.stringify(win ? 'あなたの勝ち' : 'あおさんの勝ち')})`,
        rematch: (page) => click(page, '#online-ready'),
        back: async (page) => page.waitFor(`document.body.classList.contains('is-online') && ${visible('#opponents')}`),
        async leave(page) {
            await page.eval('window.confirm = () => true; true');
            await click(page, '#room-button');
            await click(page, '#online-leave');
        },
        left: `document.querySelector('#opponents .opponent')?.dataset.state === 'left'`
    },
    'mine-blocks': {
        ready: 'window.__app && typeof onlineState === "object"',
        open: '#topOnline', name: '#onlineName', create: '#onlineCreate', rooms: '#onlineRooms button', lobby: '#onlineLobby', start: '#onlineStart',
        async setup(a, room) {
            await type(a, '#onlineWins', '1');
            for (let i = 0; i < 50 && room().settings.winsNeeded !== 1; i++) await wait(100);
        },
        playing: `getOnlineStage() === 'playing' && onlineState.currentRound !== null && document.querySelector('#onlineCountdown').hidden`,
        // 盤を解く代わりに、解けたときに盤面が呼ぶ関数を呼ぶ
        finish: (a) => a.eval('onOnlinePuzzleSolved(); true'),
        result: (win) => `${visible('#onlineResultTitle')} && document.querySelector('#onlineResultTitle').textContent.includes(${JSON.stringify(win ? 'あなたの優勝' : 'あおさんの優勝')})`,
        rematch: (page) => click(page, '#onlineNext'),
        back: async (page) => page.waitFor(`getOnlineStage() === 'playing' && !document.querySelector('#onlineModal').classList.contains('active')`),
        async leave(page) {
            await page.waitFor(`getOnlineStage() === 'playing' && onlineState.currentRound !== null && document.querySelector('#onlineCountdown').hidden`);
            await page.eval('onlineSurrender(); true');
            await click(page, '#onlineResultLeave');
        },
        left: 'onlineState.lobby.players[0].left === true'
    },
    'panel-de-pon': {
        ready: 'window.__app && window.__app.scene === "title"',
        open: '[data-mode=online]', name: '.online-name', create: '[data-action=create]', rooms: '.online-room', lobby: '#online-screen[data-view=room]', start: '#online-screen [data-action=start]',
        hiddenInLobby: ['canvas.field', '#home'],
        playing: `window.__app.scene === 'versus'`,
        // B が盤の外を長押しして、いちばん上まで積み上げる（前面のページだけが動く）
        async finish(a, b) {
            await b.cdp('Page.bringToFront');
            await b.waitFor(`window.__app.scene === 'versus' && window.__app.game.counter > 0`, 30000);
            const press = (kind) => b.eval(`document.body.dispatchEvent(new PointerEvent('${kind}', { pointerId: 1, isPrimary: true, bubbles: true, button: 0, clientX: 2, clientY: 2 })); true`);
            await press('pointerdown');
            await b.waitFor(`window.__app.scene === 'versus-end'`, 60000);
            await press('pointerup');
        },
        result: (win) => `${visible('.versus-result-title')} && document.querySelector('.versus-result-title').textContent === ${JSON.stringify(win ? 'WIN' : 'LOSE')}`,
        rematch: (page) => click(page, '[data-action=rematch]'),
        async back(page) {
            await click(page, '[data-mode=online]');
            await page.waitFor(`${visible('#online-screen[data-view=room]')} && document.querySelector('.online-guide').textContent.includes('続きは遊べません')`);
        },
        async leave(page) {
            await click(page, '#home');
            await click(page, '[data-action=yes]');
        },
        left: 'window.__app.lobby.players[0].left === true'
    }
};

export async function runCustomE2E({ game, shotDir }) {
    const ui = GAMES[game];
    const publicDir = publicDirOf(game);
    const [wsPort, webPort, chromePort] = await freePorts(3);
    const web = await startStaticServer((pathname) => (pathname === '/online-url.js' ? join(root, 'online-url.js') : fileIn(publicDir, pathname)), { port: webPort });
    const dev = startMultiDevServer({ load: loadDefinition, port: wsPort, log: () => {} });
    await new Promise((resolve) => dev.server.once('listening', resolve));
    const check = createChecklist();
    const errors = [];
    const query = `?server=${encodeURIComponent(`ws://localhost:${wsPort}`)}`;
    const room = () => [...dev.store.rooms.values()][0];
    const until = async (label, test) => {
        for (let i = 0; i < 100; i++) {
            if (test()) return;
            await wait(100);
        }
        throw new Error(`待ちきれませんでした: ${label}`);
    };
    const shoot = async (page, name) => {
        await page.cdp('Page.bringToFront');
        await page.shot(join(shotDir, `${game}-${name}.png`));
    };
    let chrome;
    try {
        chrome = await launchChrome({ port: chromePort, launchTimeout: 60000, args: NO_THROTTLE });
        const open = async (host, label) => {
            const page = await chrome.openPage('about:blank', { mobile: false, onException: (text) => errors.push(`${label}: ${text}`) });
            await page.cdp('Emulation.setDeviceMetricsOverride', { ...viewportOf(game), deviceScaleFactor: 2, mobile: true });
            await page.goto(`http://${host}:${webPort}/${query}`, { ready: ui.ready });
            return page;
        };
        const a = await open('localhost', 'A');
        const b = await open('127.0.0.1', 'B');

        await click(a, ui.open);
        await a.waitFor(visible(ui.name));
        await type(a, ui.name, 'あお');
        await click(a, ui.create);
        await a.waitFor(visible(ui.lobby));
        check.ok('A: 部屋ができ、部屋の画面が出る', room()?.players.length === 1);

        await click(b, ui.open);
        await b.waitFor(visible(ui.name));
        await type(b, ui.name, 'みどり');
        await b.waitFor(visible(ui.rooms));
        check.ok('B: 参加できる部屋の一覧に A の部屋が出る', await b.eval(`document.querySelector(${JSON.stringify(ui.rooms)}).textContent.includes('あお の部屋')`));
        await click(b, ui.rooms);
        await b.waitFor(visible(ui.lobby));
        check.ok('B: 一覧から入り、2人になる', room().players.length === 2);
        if (ui.hiddenInLobby) check.ok('A: 部屋の画面の後ろに、盤やボタンが出ていない', !await a.eval(ui.hiddenInLobby.map(visible).join(' || ')));
        await shoot(a, 'lobby-A');

        await ui.setup?.(a, room);
        await click(a, ui.start);
        // 開始の合図は、前面のページでだけ進む部品があるので、1つずつ前に出して待つ
        for (const [page, label] of [[a, 'A'], [b, 'B']]) {
            await page.cdp('Page.bringToFront');
            await page.waitFor(ui.playing, 20000);
            check.ok(`${label}: 開始すると対戦の画面になる`, true);
        }

        await ui.finish(a, b, room);
        await until('対戦の終わり', () => room().status === 'ended');
        for (const [page, label, win] of [[a, 'A', true], [b, 'B', false]]) {
            await page.cdp('Page.bringToFront');
            await page.waitFor(ui.result(win), 20000);
            check.ok(`${label}: ${win ? '勝ち' : '負け'}の結果が出る`, true);
            await shoot(page, `result-${label}`);
        }
        const [mineA, mineB] = await Promise.all(['あお', 'みどり'].map(async (name) => (await dev.stats.get(name)).games[game]));
        check.ok('両方の記録が1回ずつ増え、A が勝ち・B が負けになる', mineA?.plays === 1 && mineA.wins === 1 && mineB?.plays === 1 && mineB.losses === 1, JSON.stringify({ A: mineA, B: mineB }));

        const { matchId } = room();
        for (const page of [a, b]) {
            await page.cdp('Page.bringToFront');
            await ui.rematch(page);
        }
        await until('再戦の始まり', () => room().status === 'playing' && room().matchId > matchId);
        for (const page of [a, b]) {
            await page.cdp('Page.bringToFront');
            await page.waitFor(ui.playing, 20000);
        }
        check.ok('2人が「もう一度」を押すと、次の対戦が始まる', true);

        await b.goto(`http://127.0.0.1:${webPort}/${query}&room=${room().code}`, { ready: ui.ready });
        await ui.back(b);
        await until('B の接続', () => room().players[1].connectionId);
        check.ok('B: 読み込み直しても、同じ席の部屋に戻る', room().players.length === 2 && !room().players[1].left);
        await shoot(b, 'back-B');

        await a.cdp('Page.bringToFront');
        await ui.leave(a);
        await until('A の退出', () => room().players[0].left);
        await b.cdp('Page.bringToFront');
        await b.waitFor(ui.left, 10000);
        check.ok('A が部屋を出ると、B の画面に伝わる', true);
        await shoot(b, 'left-B');
        check.ok('画面のエラーがない', errors.length === 0, errors.slice(0, 3).join(' | '));
    } catch (error) {
        check.ok('通し試験が最後まで進む', false, `${String(error.message).slice(0, 400)}${errors.length ? ` / 画面: ${errors.slice(0, 2).join(' | ')}` : ''}`);
    } finally {
        await chrome?.close();
        await dev.close();
        await new Promise((resolve) => web.close(resolve));
    }
    return check.report();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const argv = process.argv.slice(2);
    const at = argv.indexOf('--shots');
    const shotDir = at >= 0 ? argv.splice(at, 2)[1] : mkdtempSync(join(tmpdir(), 'online-e2e-'));
    const games = argv.length > 0 ? argv : CUSTOM_LOBBY;
    const unknown = games.filter((game) => !GAMES[game]);
    if (unknown.length > 0) {
        console.error(`この試験で扱うのは ${CUSTOM_LOBBY.join('・')} だけです: ${unknown.join(' ')}`);
        process.exit(2);
    }
    if (!existsSync(shotDir)) mkdirSync(shotDir, { recursive: true });
    for (const game of games) {
        console.log(`### ${game}`);
        await runCustomE2E({ game, shotDir });
    }
}
