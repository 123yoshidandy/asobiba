// オンライン対戦の場面の通し試験：3人まで・長い名前・続けて2局・切断と CPU への引き継ぎ・戻ったときの知らせ（基本の流れは online-e2e.mjs）
// 使い方: node scripts/online-e2e-scenes.mjs <ゲーム> [--players 3] [--skip-rematch] [--shots <フォルダ>]
// - 全角12文字の名前の人が、招待 URL から入る（人数は、ゲームの上限まで。足りなければ CPU を足す）
// - 1局目を終わりまで打ち、A だけが「もう一度」を押して2局目を始める。ほかの人は結果を見たまま2局目に入る
//   2局目の初めに、1局目の初めにはなかった窓が開いたままなら NG（--skip-rematch を付けると、1局目の途中から次の場面に進む）
// - 最後の席の人が切断する。A がゲームの窓を開いていても「CPU に替える」の知らせを押せて、替えたあとも対戦が進む（か、終わる）
//   切れた人が戻ると、部屋には入れず、理由が出る
// - 切断してから替えられるまでの猶予は、この試験のサーバーだけ短くする。NG があれば終了コード1
// - 観戦できるゲーム（定義の maxSpectators と spectatorView）では、もう1つの画面が観戦で入り、盤が出る・手が進むと進む・
//   席だけの秘密が出ない・操作が断られる・終局の結果が出る、を確かめる（結果は、--skip-rematch を付けないときだけ）
// - 今の人数では始められないゲーム（定義の canStart）は、人数の設定があれば合わせ、合わせられなければ2人で通す
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { launchChrome, createChecklist } from 'netplay-kit/tools/chrome.mjs';
import { startMultiDevServer } from 'netplay-kit/server/dev-server.js';
import { BOARD_DRAWN, CUSTOM_LOBBY, NO_THROTTLE, createE2EPicker, freePorts, publicDirOf, viewportOf } from './online-e2e.mjs';
import { loadDefinition } from './dev-online.mjs';
import { canSpectate, leakedSecrets, secretsOf } from './online-e2e-spectate-rules.mjs';
import { fileIn, startStaticServer } from './lib/static-server.mjs';

const NAMES = ['あいうえおかきくけこさし', 'たちつてとなにぬねのはひ', 'まみむめもやゆよらりるれ']; // 名前の上限の長さ
const GRACE_MS = 1500;
const MAX_MOVES = 2000;    // 1局に打つ手の上限（止まらないゲームの安全装置）
const NO_MOVE_MS = 30000;  // 打てる席がないまま、これだけたったら止まったとみなす
const SETTLE_MS = 1500;    // 始まりの動きが落ち着くまで
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function parseArgs(argv) {
    const args = { game: null, players: NAMES.length, rematch: true, shots: null };
    const rest = [...argv];
    while (rest.length > 0) {
        const arg = rest.shift();
        if (arg === '--players') args.players = Number(rest.shift());
        else if (arg === '--skip-rematch') args.rematch = false;
        else if (arg === '--shots') args.shots = rest.shift();
        else if (!arg.startsWith('--')) args.game = arg;
    }
    return args;
}

// 画面を開く人数：頼まれた数を、2人以上・ゲームの上限まで・用意した名前の数までに収める
export const humanCount = (requested, maxPlayers = 2) => Math.max(2, Math.min(requested, maxPlayers, NAMES.length));

// 部屋の人数を表す設定の項目の名前
const COUNT_KEYS = ['count', 'players', 'playerCount'];

// 始め方を決める：画面を開く人数 humans と、始める前に変える設定 patch（変えなければ null）
// 部屋の人数（足りない分は CPU）で定義の canStart が断るときは、人数の設定を合わせる。合わせられなければ2人にする
export function planStart(definition, humans) {
    const defaults = definition.settings?.defaults?.() ?? {};
    const tryCount = (n) => {
        const total = Math.max(n, definition.minPlayers ?? 2);
        const players = Array.from({ length: total }, () => ({ connected: true, left: false, isCPU: false }));
        const starts = (settings) => !definition.canStart?.({ players, settings });
        if (starts(defaults)) return { humans: n, patch: null };
        for (const key of COUNT_KEYS.filter((name) => name in defaults)) {
            const patch = { [key]: typeof defaults[key] === 'number' ? total : String(total) };
            try {
                if (starts(definition.settings.validate(patch, defaults))) return { humans: n, patch };
            } catch {
                // この人数は設定できない
            }
        }
        return null;
    };
    return tryCount(humans) ?? tryCount(2) ?? { humans: 2, patch: null };
}

// 2局目の初めに開いている窓のうち、1局目の初めにはなかったもの
export const leftOpen = (first, second) => second.filter((name) => !first.includes(name));

const COLLECT_ERRORS = 'window.__errs=[];addEventListener("error",e=>__errs.push(String(e.message)));'
    + 'addEventListener("unhandledrejection",e=>__errs.push(String(e.reason&&e.reason.message||e.reason)));';
const READY = 'window.__app && window.__app.online';
const IN_GAME = `window.__app.online.mode === 'playing' && !!window.__app.online.controller?.view && document.querySelector('.netplay-lobby').hidden`;
const OPEN_DIALOGS = `JSON.stringify([...document.querySelectorAll('dialog[open]')].map(d => d.id || d.className || '(名前なし)'))`;
const NO_OVERFLOW = 'document.documentElement.scrollWidth <= innerWidth';
const VIEW = 'JSON.stringify(window.__app.online.controller?.view ?? null)';
// 終局の結果：見えている窓か結果の欄に、勝ち負け（協力のゲームは成功・失敗）の言葉がある
const RESULT_SHOWN = `[...document.querySelectorAll('dialog[open], [id*=result], [class*=result]')].some(el => el.getBoundingClientRect().height > 0 && /勝ち|勝利|敗北|引き分け|成功|失敗/.test(el.innerText))`;

export async function runScenes({ game, players = NAMES.length, rematch = true, shots = null }) {
    if (CUSTOM_LOBBY.includes(game)) throw new Error(`${game} は入口とロビーが独自の画面なので、この試験では扱えません（node scripts/online-e2e-custom.mjs で確かめる）`);
    const definition = await loadDefinition(game);
    if (!definition) throw new Error(`${game} にゲームの定義（server/src/game-definition.js）がありません`);
    const load = async (name) => {
        const loaded = await loadDefinition(name);
        return loaded && (loaded.disconnectGraceMs === Infinity ? loaded : { ...loaded, disconnectGraceMs: GRACE_MS });
    };
    const { humans: count, patch } = planStart(definition, humanCount(players, definition.maxPlayers));
    const spectating = canSpectate(definition);
    const publicDir = publicDirOf(game);
    const moveFor = await createE2EPicker(definition, publicDir);
    const shotDir = shots ?? mkdtempSync(join(tmpdir(), 'online-e2e-scenes-'));
    mkdirSync(shotDir, { recursive: true });
    const viewport = viewportOf(game);
    const [wsPort, chromePort, ...webPorts] = await freePorts(2 + count + (spectating ? 1 : 0)); // 人ごと（と観戦の画面）に配信のポートを分け、参加情報の保存が混ざらないようにする
    const webs = await Promise.all(webPorts.map((port) => startStaticServer((pathname) => fileIn(publicDir, pathname), { port })));
    const dev = startMultiDevServer({ load, port: wsPort, log: () => {} });
    await new Promise((resolve) => dev.server.once('listening', resolve));

    const check = createChecklist();
    const consoleErrors = [];
    const label = (i) => 'ABC'[i];
    const urlOf = (i, code = null) => `http://localhost:${webPorts[i]}/?server=${encodeURIComponent(`ws://localhost:${wsPort}`)}${code ? `&room=${code}` : ''}`;
    const click = async (page, selector) => {
        await page.waitFor(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return Boolean(el && !el.disabled); })()`);
        await page.eval(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
    };
    const setName = (page, name) => page.eval(`document.querySelector('.netplay-lobby [data-ref=name]').value = ${JSON.stringify(name)}; true`);
    const shoot = async (page, name) => {
        await page.cdp('Page.bringToFront');
        await page.shot(join(shotDir, `${game}-scene-${name}.png`));
    };
    const errorsOf = (page) => page.eval('window.__errs ?? []');
    const pages = [];
    let watcher = null;
    let chrome;
    let code;
    const room = () => dev.store.rooms.get(code) ?? dev.store.rooms.get(`${game}#${code}`);

    // seats の人が、limit 手か終局まで打つ。打った手の数を返す
    const sendGapMs = 1000 / (definition.messagesPerSecond ?? 10) + 10;
    const lastSentAt = NAMES.map(() => 0);
    const play = async (seats, limit) => {
        let played = 0;
        let idleSince = null;
        while (played < limit && room().status === 'playing') {
            // 早さの競争は、数えている間（startAt まで）の操作を断るので、始まるまで待つ
            if (room().game?.startAt > Date.now()) await wait(room().game.startAt - Date.now());
            const before = room();
            const { version } = before;
            const seat = seats.find((s) => moveFor(before, s));
            if (seat === undefined) {
                idleSince ??= Date.now();
                if (Date.now() - idleSince > NO_MOVE_MS) throw new Error(`${played} 手のあと、${NO_MOVE_MS / 1000} 秒たっても打てる席がない`);
                await wait(300); // CPU の番など
                continue;
            }
            idleSince = null;
            const command = moveFor(before, seat);
            const page = pages[seat];
            await wait(Math.max(0, lastSentAt[seat] + sendGapMs - Date.now()));
            await page.waitFor('!window.__app.online.controller.awaitingResponse');
            lastSentAt[seat] = Date.now();
            if (!await page.eval(`window.__app.online.controller.send(${JSON.stringify(command)})`)) {
                await wait(200);
                continue;
            }
            await page.waitFor('!window.__app.online.controller.awaitingResponse');
            if (room().version === version) throw new Error(`席${seat} の操作が通らない：${JSON.stringify(command)}`);
            await Promise.all(seats.map((s) => pages[s].waitFor(`window.__app.online.controller.net.lastVersion >= ${room().version}`)));
            played++;
        }
        return played;
    };
    const dialogs = async () => {
        await wait(SETTLE_MS);
        return Promise.all(pages.map(async (page) => JSON.parse(await page.eval(OPEN_DIALOGS))));
    };

    const openPage = async (url, name) => {
        const page = await chrome.openPage('about:blank', { mobile: false, onConsole: (text) => { if (text.startsWith('error')) consoleErrors.push(`${name}: ${text}`); } });
        await page.cdp('Emulation.setDeviceMetricsOverride', { ...viewport, deviceScaleFactor: 2, mobile: true });
        await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: COLLECT_ERRORS });
        await page.goto(url, { ready: READY });
        return page;
    };
    const viewOf = async (page) => JSON.parse(await page.eval(VIEW));
    const watcherSync = () => watcher.waitFor(`window.__app.online.controller.net.lastVersion >= ${room().version}`);

    // 観戦の画面が対戦中の部屋に入り、1手進めて、盤・進み方・秘密・操作できないことを確かめる
    const watch = async (seats) => {
        watcher = await openPage(urlOf(count), '観戦');
        await watcher.eval('window.__app.online.open(); true');
        await watcher.waitFor(`document.querySelector('.netplay-lobby')?.hidden === false`);
        await watcher.eval(`window.__app.online.connect().net.spectate(${JSON.stringify(code)}, 'みるひと').then(() => true)`);
        await watcher.waitFor(IN_GAME);
        check.ok('観戦: 席を持たずに入り、盤が出る', await watcher.eval(`window.__app.online.controller.lobby.spectator === true && window.__app.online.controller.seat === null && ${BOARD_DRAWN}`));
        const before = JSON.stringify(await viewOf(watcher));
        await play(seats, 1);
        await watcherSync();
        const view = await viewOf(watcher);
        check.ok('観戦: 手が進むと、観戦の画面も進む', JSON.stringify(view) !== before);
        await shoot(watcher, 'watch');
        if (room().status !== 'playing') return;
        const seatViews = await Promise.all(pages.map(viewOf));
        const leaks = leakedSecrets(view, seatViews, await watcher.eval('document.body.innerHTML'));
        check.ok('観戦: 席だけの秘密が、観戦のビューと画面に出ない', leaks.length === 0, leaks.length > 0 ? leaks.slice(0, 5).join('・') : `席だけの値 ${secretsOf(seatViews).length} 件`);
        const command = seats.map((seat) => moveFor(room(), seat)).find(Boolean);
        if (!command) {
            console.log('観戦からの操作の確かめは飛ばす（打てる手がない）');
            return;
        }
        const saved = JSON.stringify(room().game);
        await watcher.eval(`(() => {
            window.__refused = null;
            const { net } = window.__app.online.controller;
            net.on('error', (error) => { window.__refused = error.code; });
            net.send('command', { command: ${JSON.stringify(command)} });
            return true;
        })()`);
        const refused = await watcher.waitFor('window.__refused', 5000).then(() => watcher.eval('window.__refused'), () => null);
        check.ok('観戦: 操作は断られて、対戦は変わらない', refused === 'spectator' && JSON.stringify(room().game) === saved, String(refused));
    };

    try {
        chrome = await launchChrome({ port: chromePort, args: NO_THROTTLE });
        for (let i = 0; i < count; i++) {
            const page = await openPage(urlOf(i, code), label(i));
            pages.push(page);
            if (i === 0) await page.eval('window.__app.online.open(); true');
            await page.waitFor(`document.querySelector('.netplay-lobby')?.hidden === false`);
            await setName(page, NAMES[i]);
            await click(page, `.netplay-lobby [data-act=${i === 0 ? 'create' : 'join'}]`);
            await page.waitFor(`window.__app.online.controller?.lobby?.status === 'lobby'`);
            if (i === 0) code = JSON.parse(await page.eval('JSON.stringify(window.__app.online.controller.lobby.roomCode)'));
        }
        const [a] = pages;
        await a.waitFor(`window.__app.online.controller.lobby.players.length === ${count}`);
        for (let n = count; n < (definition.minPlayers ?? 2); n++) {
            await click(a, '.netplay-lobby [data-act=add-cpu]');
            await a.waitFor(`window.__app.online.controller.lobby.players.length === ${n + 1}`);
        }
        if (patch) {
            await a.eval(`window.__app.online.controller.net.setSettings(${JSON.stringify(patch)}); true`);
            await a.waitFor(`Object.entries(${JSON.stringify(patch)}).every(([key, value]) => window.__app.online.controller.lobby.settings?.[key] === value)`);
        }
        check.ok(`${count}人が、12文字の名前で部屋に入る`, room().players.filter((p) => !p.isCPU).map((p) => p.name).join() === NAMES.slice(0, count).join());
        check.ok('待合室が横にはみ出さない', await a.eval(NO_OVERFLOW));
        await shoot(a, 'lobby');
        await click(a, '.netplay-lobby [data-act=start]');
        await Promise.all(pages.map((page) => page.waitFor(IN_GAME)));
        const seats = pages.map((_, i) => i);
        const firstDialogs = await dialogs();
        if (spectating) await watch(seats);
        else console.log('観戦の場面は飛ばす（このゲームは観戦できない）');

        if (rematch) {
            const played = await play(seats, MAX_MOVES);
            check.ok('1局目が終わる', room().status === 'ended', `${played} 手`);
            check.ok('対戦の画面が横にはみ出さない', (await Promise.all(pages.map((page) => page.eval(NO_OVERFLOW)))).every(Boolean));
            if (watcher) {
                await watcherSync();
                await watcher.waitFor(`window.__app.online.controller.lobby.status === 'ended'`);
                // 対戦を流して見せるゲームは、飛ばすボタンがあれば押す
                await watcher.eval(`[...document.querySelectorAll('button')].find(b => b.offsetParent !== null && /結果へ|結果を見る|スキップ/.test(b.textContent))?.click(); true`);
                // 最後の回のまとめの窓（「次へ」「続ける」で閉じる）が先に出るゲームでは、閉じて結果まで進む
                const closeSummary = `([...document.querySelectorAll('dialog[open] button')].find(b => b.offsetParent !== null && /^(次へ|続ける)$/.test(b.textContent.trim()))?.click(), false)`;
                const shown = await watcher.waitFor(`(${RESULT_SHOWN}) || ${closeSummary}`, 60000).then(() => true, () => false);
                check.ok('観戦: 終局の結果が出る', shown);
                await shoot(watcher, 'watch-result');
            }
            // A は結果のあとの「もう一度」を押す（結果が出るまで待つ。見つからなければ、同じ働きの関数を呼ぶ）
            const again = `[...document.querySelectorAll('button')].filter(b => b.offsetParent !== null && !b.disabled && !b.closest('.netplay-lobby') && /もう一度|もう1回|次の対戦/.test(b.textContent)).pop()`;
            const found = await a.waitFor(`Boolean(${again})`, 10000).then(() => true, () => false);
            await wait(SETTLE_MS);
            await Promise.all(pages.map((page, i) => shoot(page, `result-${label(i)}`)).slice(0, 1));
            console.log(`結果のあとの「もう一度」のボタン：${found ? 'ある' : '見つからない（関数で進めた）'}`);
            if (found) await a.eval(`${again}.click(); true`);
            if (!found || !await a.waitFor(`window.__app.online.mode === 'lobby'`, 5000).then(() => true, () => false)) await a.eval('window.__app.online.rematch(); true');
            const { matchId } = room();
            await click(a, '.netplay-lobby [data-panel=lobby] [data-act=start]');
            await Promise.all(pages.map((page) => page.waitFor(`${IN_GAME} && window.__app.online.controller.net.matchId !== ${JSON.stringify(matchId)}`)));
            check.ok('2局目が始まり、全員の画面が盤に切り替わる', room().status === 'playing');
            const secondDialogs = await dialogs();
            const left = secondDialogs.flatMap((names, i) => leftOpen(firstDialogs[i], names).map((name) => `${label(i)}: ${name}`));
            check.ok('2局目の初めに、1局目の窓が残っていない', left.length === 0, left.join('・'));
            await Promise.all([shoot(pages[count - 1], 'second')]);
        }
        const opening = await play(seats, 6);
        check.ok('切断の前に手が進む', opening > 0, `${opening} 手`);

        // 最後の席の人が切れる。A は、ゲームの窓を開いている（開いていなければ空の窓を開く）
        const gone = count - 1;
        const rest = seats.filter((s) => s !== gone);
        const lobby = JSON.parse(await a.eval('JSON.stringify(window.__app.online.controller.lobby)'));
        if (room().status !== 'playing' || !Number.isFinite(lobby.disconnectGraceMs)) {
            console.log(`引き継ぎの場面は飛ばす（${room().status !== 'playing' ? '対戦が先に終わった' : 'このゲームでは替えられない'}）`);
        } else {
            const errorsBefore = await errorsOf(pages[gone]);
            consoleErrors.push(...errorsBefore);
            await a.eval(`(() => {
                if (document.querySelector('dialog[open]')) return true;
                const dialog = document.createElement('dialog');
                dialog.id = 'e2e-dialog';
                document.body.append(dialog);
                dialog.showModal();
                return true;
            })()`);
            await pages[gone].goto('about:blank');
            const button = '.netplay-takeover [data-act=takeover]';
            await a.waitFor(`document.querySelector('${button}')?.closest('.netplay-takeover').hidden === false`, GRACE_MS + 15000);
            await wait(700); // 知らせが窓の手前へ移るまで
            check.ok('A: 窓を開いていても、切れた人の名前と「替える」のボタンが見えて、押せる', await a.eval(`(() => {
                const el = document.querySelector('${button}');
                const r = el.getBoundingClientRect();
                return el.closest('.netplay-takeover').textContent.includes(${JSON.stringify(NAMES[gone])})
                    && r.left >= 0 && r.right <= innerWidth && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
            })()`));
            await shoot(a, 'takeover');
            await a.eval(`document.querySelector('${button}').click(); true`);
            for (let i = 0; i < 100 && !room().players[gone].left; i++) await wait(100);
            check.ok('A が押すと、切れた人の席が替わる', room().players[gone].left === true && room().players[gone].takenOver === true);
            await a.eval(`document.querySelector('#e2e-dialog')?.remove(); true`);
            if (room().status === 'playing') {
                const more = await play(rest, 5);
                check.ok('替えたあとも、対戦が進む', more > 0 || room().status === 'ended', `${more} 手`);
            } else {
                check.ok('替えたら、対戦が終わる', room().status === 'ended');
            }
            await pages[gone].goto(urlOf(gone, code), { ready: READY });
            const message = `document.querySelector('.netplay-lobby:not([hidden]) [data-ref=message]:not([hidden])')?.textContent.trim()`;
            const told = await pages[gone].waitFor(`Boolean(${message})`, 15000).then(() => true, () => false);
            check.ok('切れた人が戻ると、部屋に入れない理由が出る', told, told ? await pages[gone].eval(message) : '');
            await shoot(pages[gone], 'returned');
        }
        const errors = [...(await Promise.all([...pages, ...(watcher ? [watcher] : [])].map(errorsOf))).flat(), ...consoleErrors];
        check.ok('画面のエラーがない', errors.length === 0, errors.slice(0, 3).join(' | '));
    } catch (error) {
        check.ok('場面の試験が最後まで進む', false, String(error.message).slice(0, 400));
        await Promise.all(pages.slice(0, 1).map((page) => shoot(page, 'stopped').catch(() => {})));
    } finally {
        await chrome?.close();
        await dev.close();
        await Promise.all(webs.map((web) => new Promise((resolve) => web.close(resolve))));
    }
    console.log(`画面：${shotDir}（${viewport.width}×${viewport.height}）`);
    return check.report();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const args = parseArgs(process.argv.slice(2));
    if (!args.game || !Number.isFinite(args.players)) {
        console.error('使い方: node scripts/online-e2e-scenes.mjs <ゲーム> [--players 3] [--skip-rematch] [--shots <フォルダ>]');
        process.exit(2);
    }
    runScenes(args).catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
