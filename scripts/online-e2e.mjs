// オンライン対戦の通し試験：ヘッドレス Chrome で2人分のページを開き、共通のロビーから部屋を作って数手打つ（AWS は使わない）
// 使い方: node scripts/online-e2e.mjs <ゲーム> [--moves 6] [--finish] [--profile] [--spectate] [--shots <フォルダ>]
// - 全ゲーム用のテスト用サーバー（dev-online.mjs と同じ）と画面の配信を、このプロセスの中で空いているポートに立て、終わったら止める（8080 は使わない）
// - A は localhost、B は 127.0.0.1 で開く（参加情報の保存が混ざらない）。A が部屋を作り、B が参加できる部屋の一覧から入り、A が始める
//   部屋はすべて公開で、部屋番号は画面に出ない（入口・一覧・待合室の文字に部屋番号がないことも確かめる）
// - 手は、サーバーの部屋の状態から選び（定義の CPU、だめならゲームの suggest）、その席のページの
//   window.__app.online.controller.send() で送る。両方のページに届いたかを、部屋の版で確かめる
// - 最後に、B の再読み込みで同じ席に戻ること、A が部屋を出ると B に届くこと、ページにエラーがないことを確かめる
// - 自分で出たら負けになるゲーム（leaveEffect が 'lose'）では、残った B に決着の窓と帯が、画面の中に見えることも確かめる
// - --finish を付けると、決まった手数で止めずに対戦の終わりまで打ち、利用者ごとの記録（docs/user-stats.md）に
//   A・B の両方の結果と、互いの勝ち負けが入ったかを確かめる
// - --profile を付けると、手を打つ間の B のページで時間のかかった関数を出す（画面が重い原因を探すとき）
// - --spectate を付けると、始まったあと3つ目の画面が一覧から観戦で入る（online-e2e-watch.mjs。観戦できないゲームは飛ばす）
// - 結果は「OK／NG 項目」で出し、NG があれば終了コード1。画面の PNG は --shots のフォルダ（省くと一時フォルダ）に置く
// - ページの大きさは、ゲームの向きに合わせて layout-check と同じスマホの大きさにする（横のゲームは 844×390）
import net from 'node:net';
import { publicDirOf as gamePublicDir } from './lib/games.mjs';
import { existsSync, readdirSync, readFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchChrome, createChecklist } from 'netplay-kit/tools/chrome.mjs';
import { startMultiDevServer } from 'netplay-kit/server/dev-server.js';
import { createMovePicker } from 'test-kit/picker.js';
import { SIZES, phoneSize } from './layout-check-rules.mjs';
import { loadDefinition } from './dev-online.mjs';
import { canSpectate } from './online-e2e-spectate-rules.mjs';
import { fileIn, startStaticServer } from './lib/static-server.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const AVOID_PORTS = [8080]; // ユーザーが自分で使う
export function parseArgs(argv) {
    const args = { game: null, moves: 6, shots: null, finish: false, profile: false, spectate: false };
    const rest = [...argv];
    while (rest.length > 0) {
        const arg = rest.shift();
        if (arg === '--moves') args.moves = Number(rest.shift());
        else if (arg === '--finish') args.finish = true;
        else if (arg === '--profile') args.profile = true;
        else if (arg === '--spectate') args.spectate = true;
        else if (arg === '--shots') args.shots = rest.shift();
        else if (!arg.startsWith('--')) args.game = arg;
    }
    return args;
}

// 空いているポートを n 個（OS に選ばせる。使わないポートは避ける）
export async function freePorts(n) {
    const ports = [];
    while (ports.length < n) {
        const port = await new Promise((resolve, reject) => {
            const server = net.createServer();
            server.once('error', reject);
            server.listen(0, '127.0.0.1', () => {
                const { port: chosen } = server.address();
                server.close(() => resolve(chosen));
            });
        });
        if (!AVOID_PORTS.includes(port) && !ports.includes(port)) ports.push(port);
    }
    return ports;
}

export const publicDirOf = (game) => gamePublicDir(join(root, 'games'), game);

// ページの大きさ：ゲームの向き（manifest の orientation。package.json の standards.orientation が any なら any）に合わせて、
// 画面の検査（layout-check）と同じスマホの大きさにする。横のゲームは 844×390、それ以外は 390×664
// 向きの宣言（landscape・landscape-primary など横、portrait・any・未記載は縦）から、大きさを決める
export function viewportFor(orientation) {
    const { width, height } = SIZES[phoneSize(String(orientation).startsWith('landscape') ? 'landscape' : orientation)];
    return { width, height };
}

export function viewportOf(game) {
    const readJson = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; } };
    const pkg = readJson(join(root, 'games', game, 'package.json'));
    const manifest = readJson(join(publicDirOf(game), 'manifest.webmanifest'));
    return viewportFor(pkg.standards?.orientation === 'any' ? 'any' : (manifest.orientation ?? 'any'));
}

// 席の一手を選ぶ。まず定義の CPU（どのゲームでも同じ形で動く）、選べなければゲームの suggest（形が違えば使わない）
// suggest の戻り値を、打てる手（なければ null）にする。{ kind, command, ... } のように手を包む形（command がなければ手なし）も、手そのものの形も受ける
export function moveOfSuggestion(result) {
    if (result === null || typeof result !== 'object') return null;
    if ('command' in result) return result.command ?? null;
    return result;
}

// 記録から手を取り出せないゲーム（記録が配列・時計で進む・CPU の相手がいない）の、手の選び方。(作り直したゲーム, 席) => 手（打てなければ null）
export const E2E_MOVES = {
    archery: (game, seat) => (game.phase === 'play' && game.queue[0] === seat ? { type: 'shoot', n: game.arrows.length, x: 100, y: 100, t: 1000 } : null),
    'penalty-kick': (game, seat) => (game.phase === 'play' && game.picks[seat] === null ? { type: 'pick', zone: (game.kicks.length + seat) % 6, n: game.kicks.length } : null),
    // 打ち返す間合いは道具では計れないので、ラケットを動かす操作だけを、2人が交代で送る
    'table-tennis': (game, seat) => (game.phase === 'play' && Math.floor(game.frame / 30) % 2 === seat ? { type: 'move', x: game.racket[seat] > 0 ? -50 : 50 } : null),
    'odd-word-out': (game, seat) => {
        if (!game.actors().includes(seat)) return null;
        if (game.phase === 'reveal') return { type: 'ready' };
        return game.phase === 'vote' ? { type: 'vote', target: game.targetsOf(seat)[0] } : { type: 'answer', choice: 0 };
    }
};

export async function createE2EPicker(definition, publicDir, game = null) {
    const cpu = createMovePicker({ definition });
    if (Object.hasOwn(E2E_MOVES, game ?? '')) return (room, seat) => E2E_MOVES[game](cpu.restore(room), seat);
    let viaSuggest = null;
    const jsDir = join(publicDir, 'js');
    for (const file of existsSync(jsDir) ? readdirSync(jsDir).filter((name) => name.endsWith('.js')) : []) {
        if (!/export (function|const) suggest/.test(readFileSync(join(jsDir, file), 'utf8'))) continue;
        const { suggest } = await import(pathToFileURL(join(jsDir, file)).href);
        viaSuggest = createMovePicker({ definition, suggest });
    }
    return (room, seat) => {
        try {
            const move = cpu.moveFor(room, seat);
            if (move) return move;
        } catch {
            // CPU で選べない形なら suggest を試す
        }
        try {
            const move = moveOfSuggestion(viaSuggest?.moveFor(room, seat));
            if (move) return move;
        } catch {
            // 「次へ」を試す
        }
        try {
            // 局と局の間の「次へ」は、CPU もヒントも選ばない
            const waiting = cpu.restore(room).waiting?.(); // 読む番の人だけが押せるゲームでは、その席で打つ
            if (Array.isArray(waiting) && waiting.length > 0 && !waiting.includes(seat)) return null;
            return [{ type: 'next' }, { type: 'nextRound' }].find((command) => cpu.restore(room).applyCommand?.(seat, command) === true) ?? null;
        } catch {
            return null;
        }
    };
}

// ページの中の、捕まえられなかった例外を集める（コンソールに出ない分）
const COLLECT_ERRORS = 'window.__errs=[];addEventListener("error",e=>__errs.push(String(e.message)));'
    + 'addEventListener("unhandledrejection",e=>__errs.push(String(e.reason&&e.reason.message||e.reason)));';
const READY = 'window.__app && window.__app.online';
// 盤面が描かれているか：文字が20字より多いか、見えている SVG の図形・canvas があるか（盤面を SVG だけで描くゲームもある）
export const BOARD_DRAWN = `(() => {
    if (document.body.innerText.length > 20) return true;
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    return [...document.querySelectorAll('svg *, canvas')].some((el) => el.tagName !== 'defs' && !el.closest('defs, symbol') && visible(el));
})()`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// タイトルの「オンラインで遊ぶ」ボタンの名前の候補（ゲームによって違う）
const ONLINE_LABELS = ['オンラインで遊ぶ', 'オンライン対戦', 'オンライン', '対戦', '対戦する'];

// 入口とロビーが独自の画面のゲーム（docs/online.md）。共通のロビーを操作するこの試験では扱えず、online-e2e-custom.mjs で確かめる
export const CUSTOM_LOBBY = ['mine-blocks', 'panel-de-pon', 'wordle'];

const FINISH_MAX_MOVES = 2000; // --finish で打つ手の上限（止まらないゲームの安全装置）

// 2ページを同時に使うので、後ろのページのタイマーを間引かせない（間引かれると、CPU の手を見せる間が何秒にも延びる）
export const NO_THROTTLE = ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'];
const NO_MOVE_MS = 30000; // 打てる席がないまま、これだけたったら止まったとみなす

// CPU プロファイル（DevTools の Profiler.stop の結果）から、自分の処理に時間を使った関数を、多い順に n 個
export function topFunctions({ nodes, samples = [], timeDeltas = [] }, n = 12) {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const total = new Map();
    samples.forEach((id, i) => {
        const { functionName, url, lineNumber } = byId.get(id).callFrame;
        const key = `${functionName || '(無名)'} ${url.split('/').slice(-2).join('/')}${url ? `:${lineNumber + 1}` : ''}`.trim();
        total.set(key, (total.get(key) ?? 0) + timeDeltas[i] / 1000);
    });
    return [...total].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, ms]) => ({ name, ms: Math.round(ms) }));
}

// 観戦の画面を飛ばす理由。観戦するなら null
export function spectateSkipReason(definition, settings) {
    if (!canSpectate(definition)) return '観戦できない（このゲームには観戦がないので、飛ばす）';
    // 早解きなど、観戦の一覧にわざと出さない設定の部屋
    if (definition.canSpectate?.(settings) === false) return '観戦できない（この設定の部屋は観戦できないので、飛ばす）';
    return null;
}

export async function runE2E({ game, moves: requestedMoves = 6, shots = null, finish = false, profile = false, spectate = false }) {
    if (CUSTOM_LOBBY.includes(game)) throw new Error(`${game} は入口とロビーが独自の画面なので、この試験では扱えません（node scripts/online-e2e-custom.mjs で確かめる）`);
    const moves = finish ? FINISH_MAX_MOVES : requestedMoves;
    const definition = await loadDefinition(game);
    if (!definition) throw new Error(`${game} にゲームの定義（server/src/game-definition.js）がありません`);
    const publicDir = publicDirOf(game);
    const moveFor = await createE2EPicker(definition, publicDir, game);
    const shotDir = shots ?? mkdtempSync(join(tmpdir(), 'online-e2e-'));
    mkdirSync(shotDir, { recursive: true });

    const viewport = viewportOf(game);
    const [wsPort, webPort, chromePort] = await freePorts(3);
    const web = await startStaticServer((pathname) => fileIn(publicDir, pathname), { port: webPort });
    const dev = startMultiDevServer({ load: loadDefinition, port: wsPort, log: () => {} });
    await new Promise((resolve) => dev.server.once('listening', resolve));

    const check = createChecklist();
    const consoleErrors = [];
    // vobaca-break は、2人が持ち込みのデッキを選んでから打つ（online-e2e-vobaca.mjs）
    const extra = game === 'vobaca-break' ? (await import('./online-e2e-vobaca.mjs')).createExtra({ definition, check, shotDir }) : null;
    let chrome;
    const watched = []; // 観戦の画面（例外を一緒に確かめる）
    const server = encodeURIComponent(`ws://localhost:${wsPort}`);
    const click = (page, selector) => page.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
    const type = (page, selector, value) => page.eval(`(() => { document.querySelector(${JSON.stringify(selector)}).value = ${JSON.stringify(value)}; return true; })()`);
    const shoot = async (page, file) => {
        await page.cdp('Page.bringToFront');
        await page.shot(file);
    };
    const lobbyOf = async (page) => JSON.parse(await page.eval('JSON.stringify(window.__app.online.controller?.lobby ?? null)'));
    const openPage = async (url, label) => {
        const page = await chrome.openPage('about:blank', { mobile: false, onConsole: (text) => { if (text.startsWith('error')) consoleErrors.push(`${label}: ${text}`); } });
        await page.cdp('Emulation.setDeviceMetricsOverride', { ...viewport, deviceScaleFactor: 2, mobile: true });
        await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: COLLECT_ERRORS });
        await page.goto(url, { ready: READY });
        return page;
    };
    // タイトルの入口のボタン：#online-button（独自のロビーのゲーム）か、よくある名前のボタン
    const onlineButton = `(document.querySelector('#online-button, [data-online-entry]') ?? [...document.querySelectorAll('button')].find(b => ${JSON.stringify(ONLINE_LABELS)}.includes(b.textContent.trim())))`;

    try {
        chrome = await launchChrome({ port: chromePort, args: NO_THROTTLE });
        const a = await openPage(`http://localhost:${webPort}/?server=${server}`, 'A');
        const b = await openPage(`http://127.0.0.1:${webPort}/?server=${server}`, 'B');
        await extra?.prepare(a, `http://localhost:${webPort}/?server=${server}`, READY);

        // A：タイトルの「オンラインで遊ぶ」→ 名前 → 部屋を作る
        check.ok('A: タイトルにオンラインの入口のボタンが見える', await a.eval(`(() => { const b = ${onlineButton}; return Boolean(b && !b.hidden && b.offsetParent !== null); })()`));
        await a.eval(`${onlineButton}.click(); true`);
        await a.waitFor(`!document.querySelector('.netplay-lobby').hidden`);
        await type(a, '.netplay-lobby [data-ref=name]', 'あお');
        check.ok('A: 入口に部屋番号の欄と公開の選択がない', await a.eval(`!document.querySelector('.netplay-lobby [data-ref=code], .netplay-lobby [data-ref=public]')`));
        await a.waitFor(`document.querySelector('.netplay-lobby [data-ref=rooms]').textContent.includes('待っている部屋はありません')`);
        await shoot(a, join(shotDir, `${game}-menu-A.png`));
        await click(a, '.netplay-lobby [data-act=create]');
        await a.waitFor(`window.__app.online.controller?.lobby?.status === 'lobby'`);
        const lobbyA = await lobbyOf(a);
        const code = lobbyA.roomCode;
        check.ok('A: 部屋ができ（公開）、ロビーが出る', /^\d{4}$/.test(code) && lobbyA.public === true, code);
        const shownCode = (page) => page.eval(`document.querySelector('.netplay-lobby').innerText.includes(${JSON.stringify(code)})`);
        check.ok('A: ロビーに部屋番号が出ない', !await shownCode(a));
        await shoot(a, join(shotDir, `${game}-lobby-A.png`));

        // 招待URL（接続先の ?server= も残る）。部屋番号は URL の中にだけ入る
        const invite = await a.eval('window.__app.online.controller.net.inviteUrl()');
        check.ok('招待URLに部屋番号と接続先が入る', invite.includes(`room=${code}`) && invite.includes('server='), invite);

        // B：タイトルの「オンラインで遊ぶ」→ 名前 → 参加できる部屋の一覧から A の部屋に入る
        await b.eval(`${onlineButton}.click(); true`);
        await b.waitFor(`!document.querySelector('.netplay-lobby').hidden`);
        await type(b, '.netplay-lobby [data-ref=name]', 'みどり');
        const roomButton = `[...document.querySelectorAll('.netplay-lobby [data-ref=rooms] button')].find(el => el.textContent.includes('あお の部屋'))`;
        await b.waitFor(`Boolean(${roomButton})`);
        check.ok('B: 参加できる部屋の一覧に A の部屋（名前と人数）が出て、部屋番号は出ない',
            await b.eval(`${roomButton}.textContent.includes('1/') && !document.querySelector('.netplay-lobby').innerText.includes(${JSON.stringify(code)})`));
        await shoot(b, join(shotDir, `${game}-rooms-B.png`));
        await b.eval(`${roomButton}.click(); true`);
        await a.waitFor('window.__app.online.controller.lobby.players.filter(p => !p.left).length === 2');
        await b.waitFor(`window.__app.online.controller?.lobby?.status === 'lobby' && !document.querySelector('.netplay-lobby').hidden`);
        check.ok('B: 一覧から参加し、席1になる', await b.eval('window.__app.online.controller.seat') === 1);
        check.ok('A・B: 待合室に部屋番号が出ない', !await shownCode(a) && !await shownCode(b));
        await shoot(b, join(shotDir, `${game}-lobby-B.png`));

        // 人数が足りなければ、始められる人数になるまで A が CPU を足す。CPU を使えないゲームは、3人目からの画面を開いて入る
        const pages = [a, b];
        const roomNow = () => dev.store.rooms.get(dev.store.rooms.has(code) ? code : `${game}#${code}`);
        const short = (count) => count < (definition.minPlayers ?? 2) || Boolean(definition.canStart?.(roomNow()));
        for (let count = 2; count < (definition.maxPlayers ?? 2) && short(count); count++) {
            if (definition.allowCpu === false) {
                const page = await openPage(`http://p${count + 1}.localhost:${webPort}/?server=${server}`, `${count + 1}人目`);
                await page.eval(`${onlineButton}.click(); true`);
                await page.waitFor(`!document.querySelector('.netplay-lobby').hidden`);
                await type(page, '.netplay-lobby [data-ref=name]', `${count + 1}人目`);
                await page.waitFor(`Boolean(${roomButton})`);
                await page.eval(`${roomButton}.click(); true`);
                pages.push(page);
            } else {
                await click(a, '.netplay-lobby [data-act=add-cpu]');
            }
            await a.waitFor(`window.__app.online.controller.lobby.players.length === ${count + 1}`);
        }
        await extra?.lobby(a, roomNow);
        await click(a, '.netplay-lobby [data-act=start]');
        for (const [page, label] of [[a, 'A'], [b, 'B']]) {
            await page.waitFor(`window.__app.online.mode === 'playing' && !!window.__app.online.controller.view && document.querySelector('.netplay-lobby').hidden`);
            check.ok(`${label}: 開始すると盤面に切り替わる`, true);
        }

        await extra?.started(pages, roomNow);

        let watcher = null;
        const skipWatch = spectate ? spectateSkipReason(definition, roomNow().settings) : null;
        if (skipWatch) console.log(skipWatch);
        else if (spectate) {
            const { createWatcher } = await import('./online-e2e-watch.mjs');
            watcher = await createWatcher({
                game, check, shotDir, viewport, shoot, onlineButton, hostName: 'あお', boardDrawn: BOARD_DRAWN,
                open: () => openPage(`http://watch.localhost:${webPort}/?server=${server}`, '観戦')
            });
            watched.push(watcher.page);
            await watcher.join();
        }

        // 手番の席のページから打つ。部屋の版が進み、両方のページに届くまで待つ
        // 部屋のキーは今は部屋番号だけ（移行前は ゲーム#部屋番号）。どちらでも探せるようにする
        const roomKey = dev.store.rooms.has(code) ? code : `${game}#${code}`;
        let played = 0;
        let idleSince = null;
        // サーバーは送りすぎを黙って捨てる（定義の messagesPerSecond。既定は1秒に10通）ので、同じ席からはその間隔より空けて送る
        const sendGapMs = 1000 / (definition.messagesPerSecond ?? 10) + 10;
        const lastSentAt = pages.map(() => 0);
        const spent = []; // 1手ごとの、送ってから両方の画面に届くまでのミリ秒
        if (profile) {
            await b.cdp('Profiler.enable');
            await b.cdp('Profiler.start');
        }
        for (let tries = 0; tries < moves * 4 && played < moves; tries++) {
            const room = dev.store.rooms.get(roomKey);
            if (room.status !== 'playing') break;
            // 早さの競争は、数えている間（startAt まで）の操作を断るので、始まるまで待つ
            if (room.game?.startAt > Date.now()) await wait(room.game.startAt - Date.now());
            const seat = pages.findIndex((_, s) => moveFor(room, s));
            if (seat < 0) {
                idleSince ??= Date.now();
                if (Date.now() - idleSince > NO_MOVE_MS) {
                    check.ok('打てる席がある', false, `${played} 手のあと、${NO_MOVE_MS / 1000} 秒たっても手を選べない`);
                    break;
                }
                await wait(300); // CPU の番など
                continue;
            }
            idleSince = null;
            await wait(Math.max(0, lastSentAt[seat] + sendGapMs - Date.now()));
            const sentAt = Date.now();
            lastSentAt[seat] = sentAt;
            const page = pages[seat];
            const command = moveFor(room, seat);
            await page.waitFor('!window.__app.online.controller.awaitingResponse');
            if (!await page.eval(`window.__app.online.controller.send(${JSON.stringify(command)})`)) {
                await wait(200);
                continue;
            }
            await page.waitFor('!window.__app.online.controller.awaitingResponse');
            const version = dev.store.rooms.get(roomKey).version;
            if (version === room.version) {
                check.ok(`手 ${played + 1}: 席${seat} の操作が通る`, false, JSON.stringify(command));
                break;
            }
            await a.waitFor(`window.__app.online.controller.net.lastVersion >= ${version}`);
            await b.waitFor(`window.__app.online.controller.net.lastVersion >= ${version}`);
            extra?.moved(room, command);
            played++;
            spent.push(Date.now() - sentAt);
            // 観戦の画面は、頼まれた手数まで進んだところで確かめる
            if (watcher && played === Math.max(1, requestedMoves) && dev.store.rooms.get(roomKey).status === 'playing') await watcher.inspect();
        }
        extra?.report();
        await watcher?.finish(dev.store.rooms.get(roomKey));
        if (profile) {
            const { profile: result } = await b.cdp('Profiler.stop');
            console.log('B のページで時間のかかった関数（自分の処理だけ、ミリ秒）');
            topFunctions(result).forEach(({ name, ms }) => console.log(`  ${String(ms).padStart(7)}  ${name}`));
        }
        if (spent.length > 0) {
            const mean = (list) => Math.round(list.reduce((sum, ms) => sum + ms, 0) / list.length);
            const tenth = Math.ceil(spent.length / 10);
            console.log(`1手の時間：平均 ${mean(spent)}ms・最長 ${Math.max(...spent)}ms・初めの1割 ${mean(spent.slice(0, tenth))}ms・終わりの1割 ${mean(spent.slice(-tenth))}ms`);
        }
        check.ok(`${finish ? '終わりまで' : `${moves} 手を`}打ち、両方の画面に届く`, finish
            ? dev.store.rooms.get(roomKey).status === 'ended'
            : played >= moves || (played > 0 && dev.store.rooms.get(roomKey).status !== 'playing'), `${played} 手`);
        if (finish) {
            // 対戦の終わりに、サーバーが A・B の両方の記録を書く（相手ごとの勝ち負けは、互いに逆になる）
            const [mineA, mineB] = await Promise.all(['あお', 'みどり'].map(async (name) => (await dev.stats.get(name)).games[game]));
            const vsB = mineA?.vs.find((o) => o.name === 'みどり' && !o.cpu);
            const vsA = mineB?.vs.find((o) => o.name === 'あお' && !o.cpu);
            check.ok('終わると A・B の両方の記録が1回ずつ増える（オンライン）', mineA?.plays === 1 && mineA.online?.plays === 1 && mineB?.plays === 1 && mineB.online?.plays === 1,
                JSON.stringify({ A: mineA, B: mineB }));
            // 協力のゲーム（定義の result が { coop: true }）は全員が同じ結果で、相手ごとの記録は残さない（docs/user-stats.md）
            const ended = dev.store.rooms.get(roomKey);
            const coop = definition.result?.(definition.restore ? definition.restore(structuredClone(ended.game), ended) : ended.game, ended)?.coop === true;
            if (coop) {
                check.ok('協力：A・B が同じ結果で、相手ごとの記録はない', mineA?.wins === mineB?.wins && mineA?.losses === mineB?.losses && !vsA && !vsB,
                    JSON.stringify({ A: mineA, B: mineB }));
            } else {
                check.ok('A・B の相手ごとの勝ち負けが互いに逆になる', Boolean(vsA && vsB) && vsB.wins === vsA.losses && vsB.losses === vsA.wins && vsB.draws === vsA.draws,
                    JSON.stringify({ vsB, vsA }));
            }
            const outcomes = [mineA, mineB].map((s) => (s.wins ? 'win' : s.losses ? 'loss' : s.draws ? 'draw' : '?'));
            console.log(`記録：あお ${outcomes[0]}・みどり ${outcomes[1]}`);
        }
        check.ok('A・B: 盤面に何か描かれている', await a.eval(BOARD_DRAWN) && await b.eval(BOARD_DRAWN));
        await shoot(a, join(shotDir, `${game}-game-A.png`));
        await shoot(b, join(shotDir, `${game}-game-B.png`));

        // B を読み込み直すと、同じ席に戻る
        await b.goto(`http://127.0.0.1:${webPort}/?server=${server}&room=${code}`, { ready: READY });
        await b.waitFor(`window.__app.online.mode === 'playing' && !!window.__app.online.controller?.view`, 15000);
        check.ok('B: 再読み込みしても同じ席に戻り、盤面が出る', await b.eval('window.__app.online.controller.seat') === 1);

        // A がホームから部屋を出る → B に A が抜けたと届く
        const before = await lobbyOf(b);
        const loses = before.status === 'playing' && ['lose', 'resign'].includes(before.leaveEffect); // 自分で出たら負けになるゲーム
        // B がゲームの窓（選ぶ窓・遊び方など）を開いている間に A が抜けても、決着の窓が隠れないことを見る。開いていなければ、空の窓を開いておく
        if (loses) {
            await b.eval(`(() => {
                if (document.querySelector('dialog[open]')) return true;
                const dialog = document.createElement('dialog');
                document.body.append(dialog);
                dialog.showModal();
                return true;
            })()`);
        }
        await a.eval('window.__app.online.confirmLeave(); true');
        if (loses) check.ok('A: 出る前の確認に、負けになると出る', await a.eval(`document.querySelector('.netplay-lobby [data-ref=leave-note]').textContent.includes('あなたの負け')`));
        await click(a, '.netplay-lobby [data-panel=leave] [data-act=leave]');
        await a.waitFor(`window.__app.online.mode === 'closed'`);
        await b.waitFor('window.__app.online.controller.lobby.players[0].left === true');
        check.ok('A: 部屋を出るとタイトルに戻り、B には A が抜けたと届く', true);
        if (loses) check.ok('A が出たら、対戦が終わる', (await lobbyOf(b)).status === 'ended');
        if (loses && before.leaveEffect === 'lose') {
            // 残った B に決着の窓が出る。［盤を見る］で閉じると、画面の下に帯が出る（どちらも画面からはみ出さず、ボタンを押せる）
            const inView = (selector) => b.eval(`(() => {
                const el = document.querySelector(${JSON.stringify(selector)});
                if (!el) return false;
                const r = el.getBoundingClientRect();
                const buttons = [...el.querySelectorAll('button')].filter((x) => x.offsetParent !== null);
                const hit = (x) => { const q = x.getBoundingClientRect(); return x.contains(document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)); };
                return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && buttons.length >= 2 && buttons.every(hit);
            })()`);
            await b.waitFor(`window.__app.online.mode === 'forfeit'`);
            check.ok('B: 「あなたの勝ち」の窓が画面の中に出て、ボタンを押せる', await inView('.netplay-lobby [data-panel=forfeit]')
                && await b.eval(`document.querySelector('.netplay-lobby [data-ref=forfeit-text]').textContent === 'あおさんが部屋を出たので、あなたの勝ちです'`));
            await shoot(b, join(shotDir, `${game}-forfeit-B.png`));
            await click(b, '.netplay-lobby [data-panel=forfeit] [data-act=back-to-game]');
            check.ok('B: 盤を見ている間は、終わったことを知らせる帯が画面の中に出て、ボタンを押せる', await inView('.netplay-ended')
                && await b.eval(`document.querySelector('.netplay-ended').textContent.includes('対戦は終わりました')`));
            await shoot(b, join(shotDir, `${game}-ended-B.png`));
        }

        const errors = [...await a.eval('window.__errs'), ...await b.eval('window.__errs'), ...consoleErrors];
        for (const page of watched) errors.push(...await page.eval('window.__errs'));
        check.ok('画面のエラーがない', errors.length === 0, errors.slice(0, 3).join(' | '));
    } catch (error) {
        check.ok('通し試験が最後まで進む', false, String(error.message).slice(0, 400));
    } finally {
        await chrome?.close();
        await dev.close();
        await new Promise((resolve) => web.close(resolve));
    }
    console.log(`画面：${shotDir}（${viewport.width}×${viewport.height}）`);
    return check.report();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const args = parseArgs(process.argv.slice(2));
    if (!args.game || !Number.isFinite(args.moves)) {
        console.error('使い方: node scripts/online-e2e.mjs <ゲーム> [--moves 6] [--finish] [--profile] [--spectate] [--shots <フォルダ>]');
        process.exit(2);
    }
    runE2E(args).catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
