// 自動対局の「部屋を通す」モード（auto-play.mjs --room）：テスト用サーバーの部屋に人と CPU を入れ、人の席はヒントの手で打って終局まで進める
// - 人数は最少と最多。CPU を使えるゲームは、人1人と人2人（残りは CPU）。始めるのに2人いるゲームの「人1人」は、途中で1人が抜けて CPU が引き継ぐ
// - 設定は既定と、1つだけ替えたもの。選べる値は、ゲームの js に書いてある言葉と数を validate に通して調べる
// - 見つけるもの：例外・断られ続ける手・局面が変わらない・打てる人がいない・終局しない・保存から戻したビューとの食い違い・大きすぎるメッセージ
// - 手の選び方は、ゲームの test/online.test.js が testOnline に渡している suggest・pick を使う（打てなければ定義の CPU に選ばせる）
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { createTestServer, createSeededRandom } from 'netplay-kit/server/testing.js';
import { createMovePicker } from '../packages/test-kit/picker.js';
import { withFastForward } from '../packages/test-kit/fast-forward.js';

const MAX_MOVES = 5000; // ここまで打って終わらなければ、終局しないとみなす
const MAX_SAME = 40; // 続けてこの回数、局面が変わらなければ止まったとみなす
const MAX_REJECTED = 5; // 続けて断られた回数
const MAX_VALUES = 6; // 設定1つにつき試す値の数
const MAX_BYTES = 128 * 1024;
const RESTORE_RATE = 0.05;

// ===== 設定の値 =====

const NUMBERS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 19, 20, 24, 25, 30, 36, 40, 50, 60, 90, 100, 120, 150, 180, 200, 300, 500, 1000];

// ソースに書かれた言葉（文字列と、オブジェクトのキー）と、選択肢（value: …）の値
export function wordsIn(sources) {
    const words = new Set();
    const options = new Set();
    for (const source of sources) {
        for (const [, word] of source.matchAll(/['"]([A-Za-z0-9_+-]{1,24})['"]/g)) words.add(word);
        for (const [, word] of source.matchAll(/[{,]\s*([A-Za-z][A-Za-z0-9_]{0,23})\s*:/g)) words.add(word);
        for (const [, quoted, number] of source.matchAll(/\bvalue:\s*(?:'([^'\n]{1,24})'|(\d+))/g)) options.add(quoted ?? Number(number));
    }
    return { words: [...words], options: [...options] };
}

// 既定から1つだけ替えた設定の一覧 [{ key, value }]。validate がその値を受け付けたものだけ
export function settingVariants(settings, { words = [], options = [] } = {}, max = MAX_VALUES) {
    if (!settings?.validate) return [];
    const defaults = settings.defaults?.() ?? {};
    const accepts = (key, value) => {
        try {
            return settings.validate({ [key]: value }, { ...defaults })?.[key] === value;
        } catch {
            return false;
        }
    };
    const found = [];
    for (const [key, value] of Object.entries(defaults)) {
        let pool;
        if (typeof value === 'boolean') pool = [!value];
        else if (typeof value === 'number') pool = accepts(key, 987654) ? options : [...options, ...NUMBERS];
        else if (typeof value === 'string') {
            // 何でも受け付ける設定は、選択肢に書かれた値だけにする
            pool = accepts(key, '__none__') ? options : [...options, ...words, ...NUMBERS.map(String), 'on', 'off'];
        } else continue;
        const values = [...new Set(pool)].filter((next) => typeof next === typeof value && next !== value && accepts(key, next));
        // 多いときは、端から端まで間を空けて選ぶ
        const picked = values.length <= max ? values : Array.from({ length: max }, (_, i) => values[Math.round(i * (values.length - 1) / (max - 1))]);
        found.push(...picked.map((next) => ({ key, value: next })));
    }
    return found;
}

// ===== 部屋の組み合わせ =====

export function minHumansOf(definition) {
    return definition.minHumans ?? Math.min(2, definition.maxPlayers ?? 4);
}

// 流す組み合わせ。humans は最後に残る人の数、join は部屋に入る人の数（join > humans なら途中で抜ける）
export function roomCases(definition, variants = []) {
    const min = definition.minPlayers ?? 2;
    const max = definition.maxPlayers ?? 4;
    const need = minHumansOf(definition);
    const seats = [...new Set([min, max])].flatMap((count) => {
        const wanted = definition.allowCpu ? [1, 2] : [count];
        return wanted.filter((humans) => humans <= count).map((humans) => {
            const join = Math.min(count, Math.max(humans, need));
            return { count, humans, join };
        });
    });
    const unique = seats.filter((c, i) => seats.findIndex((d) => d.count === c.count && d.humans === c.humans) === i
        && (c.join === c.humans || (definition.onPlayerGone && c.humans >= 1)));
    const label = (c, variant) => `${c.count}人・人${c.humans}${c.join > c.humans ? '（途中で抜ける）' : ''}${variant ? `・${variant.key}=${variant.value}` : ''}`;
    const plain = unique.map((c) => ({ ...c, variant: null, label: label(c, null) }));
    // 設定を替えたものは、人数の組を順に回す
    const changed = unique.length === 0 ? [] : variants.map((variant, i) => {
        const c = unique[i % unique.length];
        return { ...c, variant, label: label(c, variant) };
    });
    return [...plain, ...changed];
}

// ===== 手の選び方 =====

let stubbed = false;
// テストのファイルを vitest なしで読み、testOnline に渡している指定だけを取り出す
function stubTestModules() {
    if (stubbed) return;
    stubbed = true;
    const any = 'const p = new Proxy(function () {}, { get: (_, k) => (k === "then" ? undefined : k === Symbol.toPrimitive ? () => "" : p), apply: () => p, construct: () => p });';
    const names = ['describe', 'it', 'test', 'expect', 'vi', 'beforeEach', 'afterEach', 'beforeAll', 'afterAll', 'assert', 'suite', 'expectTypeOf'];
    const sources = {
        'stub:vitest': `${any} ${names.map((name) => `export const ${name} = p;`).join('')}`,
        'stub:online': 'export function testOnline(options) { (globalThis.roomOnlineOptions ??= []).push(options); } export function randomKeysIn() { return []; }'
    };
    const targets = { vitest: 'stub:vitest', 'test-kit/online.js': 'stub:online' };
    registerHooks({
        resolve: (specifier, context, next) => (targets[specifier] ? { url: targets[specifier], shortCircuit: true } : next(specifier, context)),
        load: (url, context, next) => (sources[url] ? { format: 'module', source: sources[url], shortCircuit: true } : next(url, context))
    });
}

async function pickerOptions(root, game, definition) {
    const test = join(root, 'games', game, 'test/online.test.js');
    if (existsSync(test)) {
        stubTestModules();
        globalThis.roomOnlineOptions = [];
        try {
            await import(pathToFileURL(test).href);
        } catch (error) {
            console.error(`-- ${game}：online.test.js が読めない（${error.message}）`);
        }
        const found = globalThis.roomOnlineOptions.find((o) => o.definition === definition) ?? globalThis.roomOnlineOptions[0];
        if (found) return { suggest: found.suggest ?? null, pick: found.pick ?? null };
    }
    const player = join(root, 'games', game, 'public/js/cpu-player.js');
    const module = existsSync(player) ? await import(pathToFileURL(player).href) : {};
    return { suggest: module.suggest ? (game, seat) => commandOf(module.suggest(game, seat)) : null, pick: null };
}

// 画面の手引き用の suggest は、操作を { command, … } に包んで返すことがある（katan の goal など）。送るのは中の操作だけ
export function commandOf(found) {
    return found && !found.type && found.command?.type ? found.command : found ?? null;
}

export function sourcesOf(root, game) {
    return ['server/src', 'public/js'].flatMap((dir) => {
        const path = join(root, 'games', game, dir);
        if (!existsSync(path)) return [];
        return readdirSync(path).filter((file) => file.endsWith('.js') && !/(-kit|cpu-levels|safe-storage|random|sw-core|pwa)\.js$/.test(file))
            .map((file) => readFileSync(join(path, file), 'utf8'));
    });
}

// ===== command 以外の操作で進むゲーム =====

// 端末で解いて結果だけを送る早解き・全員が同時に進むゲームは、ヒントや CPU から操作を作れないので、ここで作る
// 返すのは、その席が今送る { action, payload }（送るものがなければ null）。game は保存された部屋の中身
const OWN_MOVES = {
    // 早解き：解けた（ときどき降参）を知らせる
    'mine-blocks': () => (game, seat, random) => (game.phase !== 'playing' || game.round.results[seat] ? null
        : { action: random() < 0.8 ? 'solved' : 'surrender', payload: { round: game.round.number } }),
    // 同時に答える：ときどき正解を混ぜる
    wordle: async (load) => {
        const { pickAnswer } = await load('logic.js');
        return (game, seat, random) => (game.phase !== 'playing' || game.pending[seat] !== null ? null
            : { action: 'guess', payload: { round: game.round, word: random() < 0.2 ? game.secret : pickAnswer(game.mode, random) } });
    },
    // 盤は端末で進み、サーバーは中継と負けの申告だけを扱う
    'panel-de-pon': () => (game, seat, random) => (game.loser !== null ? null
        : random() < 0.8 ? { action: 'relay', payload: { kind: 'attack', data: { rows: 1 } } } : { action: 'lose', payload: {} }),
    // 協力の盤（早解きは online.test.js の pick が打つ）：ヒントの入力を送る
    nonogram: async (load) => {
        const { getType } = await load('puzzles/registry.js');
        return (game, seat) => {
            if (game.mode !== 'coop' || game.phase !== 'playing') return null;
            const entry = game.puzzles[game.index];
            const hint = getType(entry.type).hint(entry.puzzle, game.board);
            return hint && { action: 'command', payload: { command: { type: 'coop', items: [{ id: game.players[seat].ack + 1, index: game.index, input: hint.input }] } } };
        };
    }
};

async function ownMoves(root, game) {
    const load = (file) => import(pathToFileURL(join(root, 'games', game, 'public/js', file)).href);
    return Object.hasOwn(OWN_MOVES, game) ? OWN_MOVES[game](load) : null;
}

// ===== 1局 =====

const json = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

// 過去の出来事に写した isCPU・actors は、席を替えると再現で変わるので比べない
export function comparable(view, inEvents = false) {
    if (Array.isArray(view)) return view.map((item) => comparable(item, inEvents));
    if (!view || typeof view !== 'object') return view;
    return Object.fromEntries(Object.entries(view)
        .filter(([key]) => !(inEvents && (key === 'isCPU' || key === 'actors')))
        .map(([key, item]) => [key, comparable(item, inEvents || key === 'events')]));
}

// 届いたビューと、保存から作り直したビューで違う項目の名前（大きすぎて縮めた events は、新しい側だけを比べる）
// ignore：保存に持たないと決めた項目（定義の notRestoredViewKeys。理由は定義に書く）
export function viewDiff(received, restored, ignore = []) {
    const a = comparable(received) ?? {};
    let b = comparable(restored) ?? {};
    if (Array.isArray(a.events) && Array.isArray(b.events) && b.events.length > a.events.length) b = { ...b, events: b.events.slice(b.events.length - a.events.length) };
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => !ignore.includes(key) && !isDeepStrictEqual(a[key], b[key]));
}

// 最初に違う場所（原因を探すための手がかり）
function firstDiff(a, b, path) {
    if (a && b && typeof a === 'object' && typeof b === 'object') {
        const key = [...new Set([...Object.keys(a), ...Object.keys(b)])].find((k) => !isDeepStrictEqual(a[k], b[k]));
        if (key !== undefined) return firstDiff(a[key], b[key], `${path}.${key}`);
    }
    return `${path}：届いた ${shorten(a)} → 戻した ${shorten(b)}`;
}

const shorten = (value) => JSON.stringify(value)?.slice(0, 200);

export async function playRoom(definition, { suggest = null, pick = null, own = null } = {}, roomCase, { seed, seconds, maxMoves = MAX_MOVES }) {
    const info = { moves: 0, rejected: 0, fallback: 0 };
    const fail = (reason) => ({ ...info, status: 'fail', reason });
    const skip = (reason) => ({ ...info, status: 'skip', reason });
    const random = createSeededRandom(seed ^ 0x9e3779b9);
    const server = createTestServer(withFastForward(definition), { seed }); // 時刻で進むゲームは、手に付けた早送りで進める
    const { moveFor, cpuPick, restore } = createMovePicker({ definition, suggest, pick });
    const start = performance.now();
    let last = null;
    try {
        const clients = await server.createRoom(Array.from({ length: roomCase.join }, (_, i) => `P${i + 1}`));
        for (let n = roomCase.join; n < roomCase.count; n++) await clients[0].send('addCpu');
        if (roomCase.variant) await clients[0].send('setSettings', { settings: { [roomCase.variant.key]: roomCase.variant.value } });
        await clients[0].send('start');
        if (clients[0].last('lobby')?.status !== 'playing') return skip(`始められない（${clients[0].last('error')?.message}）`);

        let humans = clients.map((_, seat) => seat);
        const leaveAt = roomCase.join > roomCase.humans ? Math.floor(random() * 20) : -1;
        let left = false;
        let same = 0;
        let idle = 0;
        let consecutive = 0;
        let before = '';

        // 届いた最後のビューと、保存した部屋から作り直したビューを比べる
        const restoreCheck = async () => {
            const room = await server.service.loadRoom(clients.code);
            if (!room.game) return null;
            const game = restore(room);
            const lobby = server.service.lobbyState(room);
            for (const seat of humans) {
                const message = clients[seat].last('state');
                if (!message || message.matchId !== room.matchId || message.version !== room.version) continue;
                // 本番は JSON で送るので、両側を JSON にして比べる（テスト用サーバーは、そのまま渡してくる）
                const received = json(message.view);
                const restored = json(definition.view(game, seat, { since: message.since, room: lobby }));
                const keys = viewDiff(received, restored, definition.notRestoredViewKeys);
                if (keys.length) return `保存から戻すとビューが違う（席 ${seat}：${keys.join('・')}。${firstDiff(comparable(received)[keys[0]], comparable(restored)[keys[0]], keys[0])}）`;
            }
            return null;
        };

        for (;;) {
            const room = await server.service.loadRoom(clients.code);
            if (room.status !== 'playing') break;
            if (info.moves >= maxMoves) return fail(`終局しない（${maxMoves} 手。最後の操作 ${shorten(last)}）`);
            if (performance.now() - start > seconds * 1000) return { ...info, status: 'partial', reason: `${info.moves} 手で打ち切り` };

            if (!left && leaveAt >= 0 && info.moves >= leaveAt) {
                left = true;
                const leaver = roomCase.join - 1;
                const effect = server.service.lobbyState(room).leaveEffect;
                if (effect === 'lose' || effect === 'resign') {
                    await clients[leaver].disconnect();
                    server.clock.now += server.service.lobbyState(room).disconnectGraceMs ?? 0;
                    await clients[0].send('takeoverSeat', { seat: leaver });
                } else if (effect === 'cpu') await clients[leaver].send('leave');
                else return skip(`抜けた席を CPU が引き継がない（${effect}）`);
                humans = humans.filter((seat) => seat !== leaver);
                continue;
            }

            // 打てる人の席を、毎回違う順で探す
            const order = humans.map((seat) => [random(), seat]).sort((a, b) => a[0] - b[0]).map(([, seat]) => seat);
            let seat;
            let command = null;
            for (const s of order) {
                command = moveFor(room, s);
                if (command) { seat = s; break; }
            }
            if (!command && (suggest || pick)) {
                for (const s of order) {
                    command = cpuPick(room, s);
                    if (command) { seat = s; info.fallback++; break; }
                }
            }
            let send = command && { action: 'command', payload: { command } };
            if (!send && own) {
                for (const s of order) {
                    send = own(structuredClone(room.game), s, random);
                    if (send) { seat = s; break; }
                }
            }
            if (!send) {
                // 時計で進むゲームは期限まで、ほかは1分進めて、届いたメッセージで進むかを見る
                const deadline = definition.deadline?.(restore(room), room);
                server.clock.now = Number.isFinite(deadline) ? Math.max(deadline, server.clock.now + 1) : server.clock.now + 60_000;
                await clients[0].send('ping', { version: room.version });
                const after = await server.service.loadRoom(clients.code);
                idle = after.version === room.version ? idle + 1 : 0;
                if (idle > 3) {
                    const game = restore(after);
                    const cpuTurn = definition.cpu && (!definition.cpu.needsStep || definition.cpu.needsStep(game, after));
                    return fail(`進まない：打てる人がいない（${cpuTurn ? 'CPU の番のまま' : 'CPU の番でもない'}。最後の操作 ${shorten(last)}）`);
                }
                if (idle === 0) info.moves++;
                continue;
            }
            idle = 0;

            const client = clients[seat];
            const errors = client.all('error').length;
            last = { seat, ...send };
            server.clock.now += 1000;
            await client.send(send.action, send.payload);
            info.moves++;
            if (client.all('error').length > errors) {
                info.rejected++;
                let message = client.last('error').message;
                // ヒントの手が断られたら、定義の CPU の手を試す
                const other = cpuPick(await server.service.loadRoom(clients.code), seat);
                const count = client.all('error').length;
                if (other) await client.send('command', { command: other });
                if (other && client.all('error').length === count) { info.fallback++; consecutive++; }
                else { consecutive++; if (other) message = client.last('error').message; }
                if (consecutive >= MAX_REJECTED) return fail(`断られ続ける（${message}。操作 ${shorten(last)}）`);
            } else consecutive = 0;

            const views = JSON.stringify(humans.map((s) => clients[s].last('state')?.view));
            same = views === before ? same + 1 : 0;
            before = views;
            if (same >= MAX_SAME) return fail(`進まない：${MAX_SAME} 回続けて局面が変わらない（最後の操作 ${shorten(last)}）`);

            for (const c of clients) {
                for (const message of c.messages) {
                    const bytes = Buffer.byteLength(JSON.stringify(message));
                    if (bytes > MAX_BYTES) return fail(`メッセージが ${bytes} バイトで 128KB を超える`);
                }
                // 見終わったメッセージは捨てる（最後の state と error の数は残す）
                const keep = [c.last('joined'), c.last('lobby'), c.last('state'), ...c.all('error').slice(-10)].filter(Boolean);
                c.messages.splice(0, c.messages.length, ...keep);
            }
            if (random() < RESTORE_RATE) {
                const wrong = await restoreCheck();
                if (wrong) return fail(wrong);
            }
        }
        const wrong = await restoreCheck();
        return wrong ? fail(wrong) : { ...info, status: 'ok' };
    } catch (error) {
        return fail(`例外：${error.stack?.split('\n').slice(0, 3).join(' ') ?? error}（最後の操作 ${shorten(last)}）`);
    }
}

// ===== まとめて流す =====

export function summaryTable(results) {
    const games = [...new Set(results.map((r) => r.game))];
    const rows = games.map((game) => {
        const own = results.filter((r) => r.game === game);
        const of = (status) => own.filter((r) => r.status === status).length;
        const sum = (key) => own.reduce((total, r) => total + (r[key] ?? 0), 0);
        return `| ${game} | ${of('ok')} | ${of('partial')} | ${of('skip')} | ${of('fail')} | ${sum('rejected')} | ${sum('fallback')} |`;
    });
    return ['| ゲーム | 成功 | 途中まで | 対象外 | 失敗 | 断られた手 | 代わりの手 |', '| --- | --: | --: | --: | --: | --: | --: |', ...rows].join('\n');
}

export async function runRooms({ root, games, args, loadDefinition, seedOf }) {
    const results = [];
    for (const game of games) {
        console.error(`… ${game}`); // 返ってこないゲームを、ログで分かるようにする
        const started = performance.now();
        const definition = await loadDefinition(game);
        if (!definition) throw new Error(`${game} にゲームの定義がありません`);
        const options = { ...await pickerOptions(root, game, definition), own: await ownMoves(root, game) };
        const cases = roomCases(definition, settingVariants(definition.settings, wordsIn(sourcesOf(root, game))))
            .filter((c) => !args.case || c.label === args.case);
        for (let round = 1; round <= args.rounds; round++) {
            for (const roomCase of cases) {
                const base = { game, round, case: roomCase.label };
                if (performance.now() - started > args.budget * 1000) {
                    results.push({ ...base, status: 'skip', reason: '1本の持ち時間を使い切った' });
                    continue;
                }
                const seed = seedOf(`${game}:${roomCase.label}`, args.seed, round);
                const result = { ...base, ...await playRoom(definition, options, roomCase, { seed, seconds: args.seconds }) };
                results.push(result);
                if (result.status === 'fail') {
                    console.log(`NG ${game}（${roomCase.label}・${round}局目・${result.moves}手）${result.reason}\n   やり直す：node scripts/auto-play.mjs --room ${game} --seed ${args.seed} --games ${round} --case '${roomCase.label}'`);
                }
            }
        }
    }
    const of = (status) => results.filter((r) => r.status === status).length;
    console.log(`\n${summaryTable(results)}\n`);
    console.log(`種 ${args.seed}：成功 ${of('ok')}・途中まで ${of('partial')}・対象外 ${of('skip')}・失敗 ${of('fail')}`);
    return results;
}
