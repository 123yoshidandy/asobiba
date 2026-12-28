// 全ゲームの自動対局：サーバーの定義の CPU に全部の席を打たせ、止まる・例外が出る・保存から戻すとずれる対局を見つける
// 使い方: node scripts/auto-play.mjs [ゲーム…] [--seed 20261225] [--games 2] [--seconds 20] [--shard 1/6] [--out <フォルダ>]
//         node scripts/auto-play.mjs --room [ゲーム…] [--seed …] [--games 1] [--seconds 20] [--budget 60] [--case '<組み合わせ>'] [--shard …] [--out …]
// - --room は、CPU を混ぜたオンラインの部屋を通す（scripts/auto-play-room.mjs）。--seconds は1局、--budget はゲーム1本の秒数
// - 種（--seed）を変えると、人数・先手・CPU の強さ・オンとオフの設定・乱数が変わる。同じ種なら同じ対局になる。省くと今日の日付（UTC）
// - 1手ごとに全員と観戦者のビューも作る。対局の途中の数か所と終わりで、保存した形から戻したビューが同じかを見る
// - 1本の1局は --seconds まで。時間切れは失敗にせず「途中まで」と数える。1手にかかった最長の時間も出す（考えている間に画面が固まるゲームを探す手がかり）
//         node scripts/auto-play.mjs --matrix [ゲーム…] [--seed …] [--games 1] [--seconds 20] [--budget 300] [--max-steps 20000] [--case '<組み合わせ>'] [--shard …] [--out …]
// - --matrix は、CPU だけで設定を1つずつ替えて強さごとに打ち、終わらない組を一覧にする（scripts/auto-play-matrix.mjs）
// - 失敗があれば終了コード1。失敗の行に、同じ対局をやり直すコマンドを出す。CI（auto-play.yml）が毎日流す
import { readdirSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { createSeededRandom } from 'netplay-kit/server/testing.js';
import { loadDefinition } from './dev-online.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_STEPS = 50000;
const LEVELS = ['easy', 'normal', 'strong'];
const CHECK_RATE = 0.02; // 1手ごとに、保存から戻す確かめをする割合

export function parseArgs(argv, today = new Date()) {
    const args = { games: [], seed: Number(today.toISOString().slice(0, 10).replaceAll('-', '')), rounds: 1, seconds: 20, shard: null, out: null, room: false, case: null, budget: 60, matrix: false, maxSteps: 20000 };
    let budgetGiven = false;

    const rest = [...argv];
    while (rest.length > 0) {
        const arg = rest.shift();
        if (arg === '--seed') args.seed = Number(rest.shift());
        else if (arg === '--games') args.rounds = Number(rest.shift());
        else if (arg === '--room') args.room = true;
        else if (arg === '--case') args.case = rest.shift();
        else if (arg === '--budget') {
            args.budget = Number(rest.shift());
            budgetGiven = true;
        } else if (arg === '--matrix') args.matrix = true;
        else if (arg === '--max-steps') args.maxSteps = Number(rest.shift());
        else if (arg === '--seconds') args.seconds = Number(rest.shift());
        else if (arg === '--out') args.out = rest.shift();
        else if (arg === '--shard') {
            const [index, total] = rest.shift().split('/').map(Number);
            if (!(index >= 1 && index <= total)) throw new Error('--shard は 1/6 のように書く');
            args.shard = { index, total };
        } else if (arg.startsWith('--')) throw new Error(`知らない引数です: ${arg}`);
        else args.games.push(arg);
    }
    if (args.matrix && !budgetGiven) args.budget = 300;
    if (![args.seed, args.rounds, args.seconds, args.budget, args.maxSteps].every((n) => Number.isFinite(n) && n > 0)) throw new Error('--seed・--games・--seconds・--budget・--max-steps は正の数');
    return args;
}

// ゲームの名前と種から、対局ごとの種を作る（ゲームを1本だけ流しても、同じ対局になる）
export function seedOf(game, seed, round) {
    let hash = 2166136261;
    for (const ch of `${game}:${seed}:${round}`) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
    return hash >>> 0;
}

// オンとオフ（真偽値・'on'/'off'）の設定と CPU の強さを、乱数で変える。断られた組み合わせは元のままにする
export function randomSettings(definition, random) {
    if (!definition.settings) return undefined;
    let settings = definition.settings.defaults?.() ?? {};
    for (const [key, value] of Object.entries(settings)) {
        const next = typeof value === 'boolean' ? random() < 0.5
            : value === 'on' || value === 'off' ? (random() < 0.5 ? 'on' : 'off')
                : /^(level|cpuLevel)$/.test(key) ? LEVELS[Math.floor(random() * LEVELS.length)] : value;
        if (next === value) continue;
        try {
            settings = definition.settings.validate ? definition.settings.validate({ [key]: next }, settings) ?? settings : { ...settings, [key]: next };
        } catch {
            // この組み合わせは選べない
        }
    }
    return definition.settings.forStart ? definition.settings.forStart(settings) : settings;
}

// 種で決めた人数で始められない設定（2人用の盤に3人など）なら、始められる人数に替える。サーバーの部屋と同じく、定義の canStart に聞く
export function startableCount(definition, wanted, settings) {
    const min = definition.minPlayers ?? 2;
    const max = Math.max(min, definition.maxPlayers ?? min);
    const blocked = (count) => {
        if (count > (definition.maxPlayersFor?.(settings ?? {}) ?? max)) return true;
        const players = Array.from({ length: count }, (_, id) => ({ id, name: `CPU${id + 1}`, isCPU: true }));
        return Boolean(definition.canStart?.({ players, settings }));
    };
    return [wanted, ...Array.from({ length: max - min + 1 }, (_, i) => min + i)].find((count) => !blocked(count)) ?? wanted;
}

// 1局打つ。{ status: 'ok'・'partial'・'skip'・'fail', … }
// count・settings を省くと、種から決める
export function playOnce(definition, { seed, seconds, count: fixedCount, settings: fixedSettings, maxSteps = MAX_STEPS }) {
    const random = createSeededRandom(seed);
    const pick = createSeededRandom(seed ^ 0x9e3779b9); // 確かめの場所を選ぶ乱数（対局の乱数と混ぜない）
    const min = definition.minPlayers ?? 2;
    const wanted = fixedCount ?? min + Math.floor(random() * (Math.min(definition.maxPlayers ?? min, 6) - min + 1));
    const settings = fixedSettings ?? randomSettings(definition, random);
    const count = fixedCount ?? startableCount(definition, wanted, settings);
    const players = Array.from({ length: count }, (_, id) => ({ id, name: `CPU${id + 1}`, isCPU: true }));
    const info = { count, settings, steps: 0, slowest: 0 };
    if (!definition.cpu?.step) return { ...info, status: 'skip', reason: 'CPU の定義がない' };
    let now = 1_000_000;
    let lastDeadline = -Infinity; // 期限の処理を呼んでも期限が進まなければ、止まったとみなす
    let game = null;
    const room = { players, settings, status: 'playing', matchId: 1, gameName: 'auto-play' };
    const views = (target) => JSON.parse(JSON.stringify([...players.map((_, seat) => definition.view(target, seat, { since: 0 })), definition.spectatorView?.(target, { since: 0 }) ?? null]));
    const restoreCheck = () => {
        if (!definition.restore) return null;
        const saved = JSON.parse(JSON.stringify(definition.persist ? definition.persist(game) : game));
        const back = views(definition.restore(saved, room));
        const live = views(game);
        if (isDeepStrictEqual(back, live)) return null;
        const seat = live.findIndex((view, i) => !isDeepStrictEqual(view, back[i]));
        const keys = Object.keys(live[seat] ?? {}).filter((key) => !isDeepStrictEqual(live[seat][key], back[seat]?.[key]));
        return `保存から戻すとビューが違う（席 ${seat}：${keys.join('・')}）`;
    };
    const start = performance.now();
    try {
        game = definition.create({ players: players.map((p) => ({ ...p })), settings, carry: undefined, matchId: 1, firstSeat: Math.floor(random() * count), random, now });
        while (!definition.isOver?.(game)) {
            if (info.steps >= maxSteps || performance.now() - start > seconds * 1000) return { ...info, status: 'partial', reason: `${info.steps} 手で打ち切り` };
            if (definition.cpu.needsStep && !definition.cpu.needsStep(game, room)) {
                // 時計で進むゲームは、期限まで時刻を進めて、サーバーと同じように期限の処理を呼ぶ
                const deadline = definition.deadline?.(game, room);
                if (!Number.isFinite(deadline) || deadline <= lastDeadline) return { ...info, status: 'fail', reason: '終わっていないのに、打てる CPU がいない' };
                lastDeadline = deadline;
                now = Math.max(now, deadline);
                definition.onDeadline({
                    get game() { return game; }, set game(next) { game = next; }, setGame(next) { game = next; },
                    room, players, settings, seat: null, message: {}, now: () => now, random, isConnected: () => true, ignore() {}
                });
                views(game);
                continue;
            }
            const before = definition.cpu.progress?.(game);
            const t = performance.now();
            const moved = definition.cpu.step(game, { random, now, room });
            info.slowest = Math.max(info.slowest, Math.round(performance.now() - t));
            if (moved === false) return { ...info, status: 'fail', reason: 'CPU が手を打てない' };
            if (before !== undefined && definition.cpu.progress(game) === before) return { ...info, status: 'fail', reason: 'CPU が打っても進まない' };
            info.steps++;
            now += 1000;
            views(game);
            const wrong = pick() < CHECK_RATE ? restoreCheck() : null;
            if (wrong) return { ...info, status: 'fail', reason: wrong };
        }
        const wrong = restoreCheck();
        if (wrong) return { ...info, status: 'fail', reason: wrong };
        definition.result?.(game, room);
        return { ...info, status: 'ok' };
    } catch (error) {
        return { ...info, status: 'fail', reason: `例外：${error.stack?.split('\n').slice(0, 3).join(' ') ?? error}` };
    }
}

function save(args, results) {
    if (!args.out) return;
    mkdirSync(args.out, { recursive: true });
    writeFileSync(join(args.out, 'results.json'), JSON.stringify({ seed: args.seed, results }, null, 1));
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const all = readdirSync(join(root, 'games')).filter((game) => existsSync(join(root, 'games', game, 'server/src/game-definition.js'))).sort();
    const games = args.games.length ? args.games : all.filter((_, i) => !args.shard || i % args.shard.total === args.shard.index - 1);
    if (args.matrix) {
        // 総当たりのモード。ゲームを名指ししたときも、--shard で分ける
        const { runMatrix } = await import('./auto-play-matrix.mjs');
        const list = (args.games.length ? args.games : all).filter((_, i) => !args.shard || i % args.shard.total === args.shard.index - 1);
        const results = await runMatrix({ root, games: list, args, playOnce, seedOf, onGame: (done) => save(args, done) });
        save(args, results);
        if (results.some((r) => r.status === 'fail')) process.exitCode = 1;
        return;
    }
    if (args.room) {
        // 部屋の処理を使うモード
        const { runRooms } = await import('./auto-play-room.mjs');
        const results = await runRooms({ root, games, args, loadDefinition, seedOf });
        save(args, results);
        if (results.some((r) => r.status === 'fail')) process.exitCode = 1;
        return;
    }
    const results = [];
    for (const game of games) {
        const definition = await loadDefinition(game);
        if (!definition) throw new Error(`${game} にゲームの定義がありません`);
        for (let round = 1; round <= args.rounds; round++) {
            const result = { game, round, ...playOnce(definition, { seed: seedOf(game, args.seed, round), seconds: args.seconds }) };
            results.push(result);
            if (result.status === 'fail') {
                console.log(`NG ${game}（${round}局目・${result.count}人・${result.steps}手）${result.reason}\n   設定 ${JSON.stringify(result.settings)}\n   やり直す：node scripts/auto-play.mjs ${game} --seed ${args.seed} --games ${round}`);
            } else if (result.status !== 'ok') console.log(`-- ${game}：${result.reason}`);
        }
    }
    const of = (status) => results.filter((r) => r.status === status).length;
    const slow = [...results].sort((a, b) => b.slowest - a.slowest).slice(0, 15).filter((r) => r.slowest >= 200);
    console.log(`種 ${args.seed}：成功 ${of('ok')}・途中まで ${of('partial')}・対象外 ${of('skip')}・失敗 ${of('fail')}`);
    if (slow.length) console.log(`1手の長いゲーム：${slow.map((r) => `${r.game} ${r.slowest}ms`).join('、')}`);
    save(args, results);
    if (of('fail') > 0) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
