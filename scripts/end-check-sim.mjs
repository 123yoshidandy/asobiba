// 開始の直後の保存から、node で全部の席を CPU にして終局まで打たせる（scripts/end-check.mjs が別のスレッドで呼ぶ）
// ゲームの対局の進行役（public/js/game-controller.js）をそのまま使い、時計を仮のものにして、待ち時間なしで回す
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { withLevel, seatOf } from './end-check-rules.mjs';

const MAX_COMMANDS = 3000;   // 終局まで進める手数の上限
const MAX_TICKS = 30000;            // 仮の時計で動かすタイマーの上限
const MAX_MS = 20000;               // 実時間の上限

const yieldNow = setImmediate;
const realNow = Date.now.bind(Date);

// setTimeout・Date.now・performance.now を仮の時計にする（このスレッドの中だけ）
function installClock() {
    let now = 0;
    let nextId = 0;
    const timers = new Map();
    const add = (fn, delay, args, every) => {
        const id = ++nextId;
        const wait = Math.max(1, Number(delay) || 0);
        timers.set(id, { id, time: now + wait, fn, args, every: every ? wait : 0 });
        return id;
    };
    const epoch = realNow();
    globalThis.setTimeout = (fn, delay, ...args) => add(fn, delay, args, false);
    globalThis.setInterval = (fn, delay, ...args) => add(fn, delay, args, true);
    globalThis.clearTimeout = globalThis.clearInterval = (id) => { timers.delete(id); };
    globalThis.requestAnimationFrame = (fn) => add(() => fn(now), 16, [], false);
    globalThis.cancelAnimationFrame = (id) => { timers.delete(id); };
    Date.now = () => epoch + now;
    Object.defineProperty(globalThis.performance, 'now', { configurable: true, value: () => now });
    return {
        // いちばん早いタイマーを1つ動かす。なければ false
        tick() {
            let first = null;
            for (const t of timers.values()) if (!first || t.time < first.time || (t.time === first.time && t.id < first.id)) first = t;
            if (!first) return false;
            now = first.time;
            if (first.every) first.time += first.every;
            else timers.delete(first.id);
            first.fn(...first.args);
            return true;
        }
    };
}

function installStorage() {
    const map = new Map();
    const state = { removed: false };   // 「続きから」の保存（commands を持つ値）が消されたら、進行役が終局とみなしたということ
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
            getItem: (k) => (map.has(k) ? map.get(k) : null),
            setItem: (k, v) => { map.set(k, String(v)); },
            removeItem: (k) => {
                if (map.get(k)?.includes('"commands"')) state.removed = true;
                map.delete(k);
            }
        }
    });
    return state;
}

// isOver のないゲーム（phase で持つもの）は、保存が消えたことで分かる
const isOver = (game) => Boolean(typeof game.isOver === 'function' ? game.isOver() : game.isOver);

async function play(dir, saved, level) {
    const clock = installClock();
    const storage = installStorage();
    const load = (file) => import(pathToFileURL(join(dir, file)).href);
    const Controller = (await load('game-controller.js')).default;
    if (typeof Controller !== 'function') throw new Error('進行役の作りが違う（クラスを公開していない）');
    const cpu = existsSync(join(dir, 'cpu-player.js')) ? await load('cpu-player.js') : {};
    let lastError = null;
    console.error = (...args) => { lastError = args.map((a) => a?.stack ?? String(a)).join(' ').split('\n')[0]; };
    console.warn = () => {};
    // 人の席はそのままで作ってから、全部の席を CPU にする（画面を作る所は人の席を見るため、席がないと落ちる進行役がある）
    const listeners = { onUpdate() {}, onError(message) { lastError = message; }, onEnd() {} };
    let controller;
    try {
        controller = new Controller(withLevel(saved, level), listeners);
    } catch (error) {
        // (席の一覧, listeners, { saved }) の形で受ける進行役
        if (!Array.isArray(saved.players)) throw error;
        controller = new Controller(saved.players, listeners, { saved, level });
    }
    // 盤面を state に持つ進行役は、game と同じ形にして扱う
    const gameOf = () => controller.game ?? (controller.state && controller.commands
        ? { players: controller.state.players, commands: controller.commands, isOver: controller.state.phase === 'end' }
        : null);
    if (!gameOf()) controller.start?.();   // start() で対局を作る進行役
    if (!gameOf()) controller.resumeGame?.(withLevel(saved, level));   // 作ったあとに、保存を渡して始める進行役
    if (!gameOf()) throw new Error('進行役の作りが違う（作っただけでは対局が始まらない）');
    for (const player of gameOf().players) {
        player.isCPU = true;
        player.cpuLevel ??= level;
    }
    const wake = () => {
        for (const name of ['scheduleCpu', 'start', 'resume', 'scheduleAuto']) controller[name]?.();
    };
    // 進行役が止まったとき（局の区切りなど、人の操作を待つ所）は、おすすめの手か「次へ」で先へ進める
    const nudge = () => {
        const { game } = controller;
        if (!game) return false;
        // CPU の1手を、画面の側から呼ぶ進行役
        if (controller.runCpuStep && controller.hasCpuWork?.()) {
            const before = game.commands.length;
            controller.runCpuStep();
            if (game.commands.length !== before) return true;
        }
        for (let seat = 0; seat < game.players.length; seat++) {
            const id = game.players[seat].id ?? seat;
            const candidates = [() => cpu.suggest?.(game, id), () => ({ type: 'next' }), () => ({ type: 'nextRound' }), () => ({ type: 'play' })];   // play は、札をめくるだけのゲーム
            for (const make of candidates) {
                try {
                    const command = make();
                    if (command && game.applyCommand(id, command)) return true;
                } catch { /* この手は使えない */ }
            }
        }
        return false;
    };
    wake();
    const started = realNow();
    let ticks = 0;
    let idle = 0;
    // 終局で進行役がゲームを手放すことがあるので、最後に見えたものを持っておく
    let last = gameOf();
    const current = () => (last = gameOf() ?? last);
    let count = current().commands.length;
    while (!isOver(current()) && !storage.removed) {
        if (current().commands.length > MAX_COMMANDS || ticks > MAX_TICKS) throw new Error(`終局まで ${MAX_COMMANDS} 手で届かない`);
        if (realNow() - started > MAX_MS) throw new Error('終局まで打たせると時間がかかりすぎる');
        const ran = clock.tick();
        ticks++;
        await new Promise((resolve) => yieldNow(resolve));
        const moved = current().commands.length !== count;
        count = current().commands.length;
        idle = moved ? 0 : idle + 1;
        if (!ran || (idle > 0 && idle % 200 === 0)) {
            if (!nudge()) {
                if (ran && idle < 5000) continue;   // 時間切れで進むゲームは、もう少し時計を回して待つ
                const why = lastError ?? (existsSync(join(dir, 'cpu-player.js')) ? null : 'CPU がないので、人の操作を代わりに打てない');
                throw new Error(`途中で止まる${why ? `（${why}）` : ''}`);
            }
            wake();
        }
    }
    const game = current();
    controller.stop?.();
    const commands = structuredClone(game.commands);
    if (commands.every((c) => seatOf(c) === null)) throw new Error('操作の記録に席がない');
    return commands;
}

const MAX_INPUTS = 5000;   // 1人用のパズルを解き終わるまでの入力の上限

// 1人用のパズル（packages/puzzle-kit の作り）：保存の問題を、ヒントを当て続けて解き、入力の並びを返す
async function solve(dir, saved) {
    const load = (file) => import(pathToFileURL(join(dir, file)).href);
    const { createSession, applyCommand, currentType, currentPuzzle } = await load('session.js');
    const session = createSession(saved.setup);
    const inputs = [];
    while (session.phase === 'playing') {
        if (inputs.length >= MAX_INPUTS) throw new Error(`${MAX_INPUTS} 回の入力で解き終わらない`);
        const hint = currentType(session).hint(currentPuzzle(session).puzzle, session.states[session.index]);
        if (!hint) throw new Error('ヒントが出ないので、解き終えられない');
        const result = applyCommand(session, { type: 'input', t: inputs.length, input: hint.input });
        if (!result.ok) throw new Error(`ヒントの入力が通らない：${result.error}`);
        inputs.push(hint.input);
    }
    return inputs;
}

const MAX_DEALS = 500;   // 解ける配りを探す上限

// 解き手（js/solver.js の solve）のあるゲーム：保存の番号（number か seed）を 1 から順に試して、解ける配りの番号を返す。
// 解き手がないゲーム（どの配りでも埋められる）は、何も変えない
async function deal(dir, saved) {
    if (!existsSync(join(dir, 'solver.js'))) return {};
    const load = (file) => import(pathToFileURL(join(dir, file)).href);
    const { createGame } = await load('game.js');
    const { solve: solveDeal } = await load('solver.js');
    if (typeof solveDeal !== 'function') return {};
    const key = 'number' in saved ? 'number' : 'seed';
    for (let value = 1; value <= MAX_DEALS; value++) {
        const result = solveDeal(createGame({ ...saved, [key]: value }));
        if (result.status === 'solved' && result.commands.length >= 2) return { [key]: value };
    }
    throw new Error(`${MAX_DEALS} 通りの配りに、解けるものがない`);
}

if (!isMainThread && workerData?.task === 'end-check-deal') {
    deal(workerData.dir, workerData.saved).then(
        (patch) => parentPort.postMessage({ patch }),
        (error) => parentPort.postMessage({ error: String(error?.message ?? error).split('\n')[0] })
    );
}

if (!isMainThread && workerData?.task === 'end-check-solo') {
    // dir：ゲームの public/js。saved：開始の直後の保存
    solve(workerData.dir, workerData.saved).then(
        (inputs) => parentPort.postMessage({ inputs }),
        (error) => parentPort.postMessage({ error: String(error?.message ?? error).split('\n')[0] })
    );
}

if (!isMainThread && workerData?.task === 'end-check') {
    // dir：ゲームの public/js。saved：開始の直後の保存。返すのは終局までの操作の記録か、進められなかった理由
    play(workerData.dir, workerData.saved, workerData.level).then(
        (commands) => parentPort.postMessage({ commands }),
        (error) => parentPort.postMessage({ error: String(error?.message ?? error).split('\n')[0] })
    );
}
