// 画面の js が読む view.X が、そのゲームのビューにあるかを調べる
// ビューは、オンライン対戦の定義（server/src/game-definition.js）で実際に作る（開始の直後と、全部の席を CPU にして進めた後）
// 自分の席の項目（view.you・view.seat など）の取り違えは失敗（終了コード1）。ほかの項目は一覧に出すだけ
// 使い方: node scripts/view-keys.mjs [ゲーム名…]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { viewReads, addedKeys, judge } from './view-keys-rules.mjs';
import { listGames, publicDirOf } from './lib/games.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const gamesDir = join(root, 'games');
const definitionOf = (game) => join(gamesDir, game, 'server', 'src', 'game-definition.js');

const MAX_STEPS = 600;        // CPU で進める手数の上限
const PLAY_MS = 150;          // 1本で CPU を進める時間の上限（超えたら、そこまでのビューで調べる）
const GAME_TIMEOUT = 5000;    // 1本の上限
// 画面の js ではないもの（共通部品の写し・規則・CPU）
const SKIP_DIRS = /^(netplay|sound|motion)$/;
const SKIP_FILES = /^(game|game-view|cpu[\w-]*|sw[\w-]*|pwa|clock-ui|review-kit|help-pictures)\.m?js$/;

// ---- 別のスレッド：ビューを作って、トップの項目を集める

function seeded(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

async function viewKeysOf(game, send) {
    Math.random = seeded(1);
    console.log = console.info = console.warn = console.error = () => {};
    const definition = (await import(pathToFileURL(definitionOf(game)).href)).default;
    const count = definition.minPlayers;
    const players = Array.from({ length: count }, (_, i) => ({ id: i, name: `P${i + 1}`, isCPU: true, cpuLevel: 'easy' }));
    let settings = definition.settings?.defaults?.() ?? {};
    for (const key of ['level', 'cpuLevel']) if (key in settings) settings = { ...settings, [key]: 'easy' };
    const state = definition.create({ players, settings, random: seeded(2) });
    // 画面の側でビューを組み直すゲーム（game-view.js の hydrate…）は、組み直した後の項目も見る
    const viewFile = join(publicDirOf(gamesDir, game), 'js', 'game-view.js');
    const client = existsSync(viewFile) ? await import(pathToFileURL(viewFile).href) : {};
    const hydrate = Object.entries(client).find(([name, value]) => name.startsWith('hydrate') && typeof value === 'function')?.[1];
    const keys = new Set();
    const add = (view) => Object.keys(view ?? {}).forEach((key) => keys.add(key));
    const collect = () => {
        for (let seat = 0; seat < count; seat++) {
            const view = definition.view(state, seat, {});
            add(view);
            if (hydrate) add(hydrate(JSON.parse(JSON.stringify(view))));
        }
        send([...keys]);
    };
    collect();
    const random = seeded(3);
    const end = Date.now() + PLAY_MS;
    try {
        for (let step = 0; step < MAX_STEPS && Date.now() < end; step++) {
            if (definition.isOver(state) || !definition.cpu?.needsStep?.(state)) break;
            if (definition.cpu.step(state, { now: (step + 1) * 5000, random }) === false) break;
        }
    } catch {
        // 進められなくても、開始の直後のビューは調べられる
    }
    collect();
}

// ---- 主のスレッド

const jsFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return SKIP_DIRS.test(entry.name) ? [] : jsFiles(join(dir, entry.name));
    return /\.m?js$/.test(entry.name) && !SKIP_FILES.test(entry.name) ? [join(dir, entry.name)] : [];
});

function collectKeys(game) {
    return new Promise((resolve) => {
        const worker = new Worker(new URL(import.meta.url), { workerData: game, stdout: true, stderr: true });
        let keys = null;
        let error = '時間切れ';
        const done = () => {
            clearTimeout(timer);
            worker.terminate();
            resolve({ keys, error });
        };
        const timer = setTimeout(done, GAME_TIMEOUT);
        worker.on('message', (message) => {
            if (message.keys) keys = message.keys;
            else {
                error = message.error;
                done();
            }
        });
        worker.on('error', (e) => { error = e.message; done(); });
        worker.on('exit', done);
    });
}

async function checkGame(game) {
    const files = jsFiles(join(publicDirOf(gamesDir, game), 'js'));
    const sources = files.map((file) => ({ file: relative(root, file), source: readFileSync(file, 'utf8') }));
    const reads = sources.flatMap(({ file, source }) => viewReads(source).map((read) => ({ ...read, file })));
    if (reads.length === 0) return { game, failures: [], notices: [] };
    if (!existsSync(definitionOf(game))) return { game, skipped: 'オンライン対戦の定義がない' };
    const { keys, error } = await collectKeys(game);
    if (!keys?.length) return { game, skipped: error.split('\n')[0].replace(/ imported from .*/, '') };
    return { game, ...judge(reads, new Set([...keys, ...sources.flatMap(({ source }) => addedKeys(source))])) };
}

async function main() {
    const all = listGames(gamesDir);
    const names = process.argv.slice(2);
    const unknown = names.filter((name) => !all.includes(name));
    if (unknown.length > 0) throw new Error(`ゲームがありません: ${unknown.join(' ')}`);
    const queue = [...(names.length > 0 ? names : all)];
    const results = [];
    await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => {
        while (queue.length > 0) {
            const game = queue.shift();
            try {
                results.push(await checkGame(game));
            } catch (error) {
                results.push({ game, skipped: error.message.split('\n')[0] });
            }
        }
    }));
    results.sort((a, b) => a.game.localeCompare(b.game));
    const skipped = results.filter((r) => r.skipped);
    const line = (read) => `  ${read.file}:${read.line} view.${read.key} ｜ ${read.text}`;
    const notices = results.flatMap((r) => r.notices ?? []);
    const failures = results.flatMap((r) => r.failures ?? []);
    if (notices.length > 0) console.log(`知らせ：ビューにない項目を読んでいる可能性（${notices.length} 行。失敗にはしない）\n${notices.map(line).join('\n')}`);
    if (skipped.length > 0) {
        const reasons = new Map();
        skipped.forEach((r) => reasons.set(r.skipped, [...reasons.get(r.skipped) ?? [], r.game]));
        console.log(`ビューを作れずに飛ばしたゲーム（${skipped.length} 本）\n${[...reasons].map(([reason, games]) => `  ${reason}：${games.join(' ')}`).join('\n')}`);
    }
    if (failures.length > 0) {
        console.error(`失敗：自分の席の項目がビューにない（${failures.length} 行）\n${failures.map(line).join('\n')}`);
        process.exitCode = 1;
    } else {
        console.log(`自分の席の項目の取り違えはありません（${results.length - skipped.length} 本）`);
    }
}

if (!isMainThread) {
    viewKeysOf(workerData, (keys) => parentPort.postMessage({ keys }))
        .then(() => parentPort.postMessage({ error: '' }), (error) => parentPort.postMessage({ error: String(error.message ?? error) }));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main().catch((error) => {
        console.error(error.message);
        process.exitCode = 2;
    }).finally(() => process.exit());
}
