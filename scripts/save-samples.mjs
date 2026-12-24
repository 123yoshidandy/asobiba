// 古い保存が今のコードで開けるかを確かめる。サーバーの定義の persist で作った対局の途中の保存を見本に残す
// 使い方: node scripts/save-samples.mjs [ゲーム…]               見本を開き、盤に戻して1手進める（失敗があれば終了コード1）
//         node scripts/save-samples.mjs --make [ゲーム…]        見本のないゲームの分だけ作る（古い見本は上書きしない）
//         node scripts/save-samples.mjs --add ゲーム…           保存の形を変えた前後などで、見本をもう1つ足す
// - 見本は scripts/fixtures/save-samples.json.gz（1MB まで）。一度残した見本は、古い版の形のまま持ち続ける
// - 保存の形は、オンラインの部屋の記録と同じ game.persist()。端末の「続きから」も、多くのゲームはこれに強さなどを足したもの。
//   端末だけの形（論理パズル・早解きの1人遊びの保存）は対象外
// - 知らせるだけの検査。CI（save-samples.yml）で手で流す
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createSeededRandom } from 'netplay-kit/server/testing.js';
import { loadDefinition } from './dev-online.mjs';
import { seedOf } from './auto-play.mjs';
import { listOnlineGames } from './lib/games.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const FIXTURE = join(root, 'scripts', 'fixtures', 'save-samples.json.gz');
export const MAX_BYTES = 1024 * 1024;
const STEPS = 24;       // 見本を作るまでに打つ手数
const SECONDS = 3;      // 1本の見本を作る時間の上限
const SEED = 406;

export const readSamples = (file = FIXTURE) => (existsSync(file) ? JSON.parse(gunzipSync(readFileSync(file))) : {});

export function pack(samples) {
    const sorted = Object.fromEntries(Object.keys(samples).sort().map((game) => [game, samples[game]]));
    const data = gzipSync(JSON.stringify(sorted), { level: 9 });
    if (data.length > MAX_BYTES) throw new Error(`見本が ${Math.round(data.length / 1024)}KB になり、1MB を超える`);
    return data;
}

const copy = (value) => JSON.parse(JSON.stringify(value));
const persist = (definition, game) => copy(definition.persist ? definition.persist(game) : game);
const roomOf = (players, settings) => ({ players, settings, status: 'playing', matchId: 1, gameName: 'save-samples' });
const playersOf = (count) => Array.from({ length: count }, (_, id) => ({ id, name: `CPU${id + 1}`, isCPU: true }));
const viewsOf = (definition, game, count) => copy([
    ...Array.from({ length: count }, (_, seat) => definition.view(game, seat, { since: 0 })),
    definition.spectatorView?.(game, { since: 0 }) ?? null
]);

// 1手（時計で進むゲームは期限の処理）を進める。進められなければ false
function advance(definition, state, { random, room }) {
    const { game } = state;
    if (definition.cpu.needsStep && !definition.cpu.needsStep(game, room)) {
        const deadline = definition.deadline?.(game, room);
        if (!Number.isFinite(deadline)) return false;
        state.now = Math.max(state.now, deadline);
        definition.onDeadline({
            get game() { return state.game; }, set game(next) { state.game = next; }, setGame(next) { state.game = next; },
            room, players: room.players, settings: room.settings, seat: null, message: {}, now: () => state.now, random, isConnected: () => true, ignore() {}
        });
        return true;
    }
    const before = definition.cpu.progress?.(game);
    if (definition.cpu.step(game, { random, now: state.now, room }) === false) return false;
    if (before !== undefined && definition.cpu.progress(game) === before) return false;
    state.now += 1000;
    return true;
}

export function makeSample(definition, { seed, steps = STEPS, date = new Date().toISOString().slice(0, 10) }) {
    const count = Math.max(definition.minPlayers ?? 2, Math.min(2, definition.maxPlayers ?? 2));
    let settings = definition.settings?.defaults?.();
    for (const key of ['level', 'cpuLevel']) if (settings && key in settings) settings[key] = 'easy'; // 速く打つ
    if (settings && definition.settings.forStart) settings = definition.settings.forStart(settings);
    const players = playersOf(count);
    // 途中で終わったら、手数を半分にして作り直す
    for (let limit = steps; limit >= 0; limit = Math.floor(limit / 2) || -1) {
        const random = createSeededRandom(seed);
        const room = roomOf(players, settings);
        const state = { now: 1_000_000, game: definition.create({ players: players.map((p) => ({ ...p })), settings, carry: undefined, matchId: 1, firstSeat: 0, random, now: 1_000_000 }) };
        const start = performance.now();
        let done = 0;
        while (done < limit && !definition.isOver?.(state.game) && performance.now() - start < SECONDS * 1000 && advance(definition, state, { random, room })) done++;
        if (definition.isOver?.(state.game) && limit > 0) continue;
        const saved = persist(definition, state.game);
        return { date, count, settings: settings ?? null, steps: done, saved };
    }
    throw new Error('途中の局面を作れない');
}

// 見本を今のコードで開く。問題があれば理由の文字列、なければ null
export function checkSample(definition, sample) {
    const { count, saved } = sample;
    const settings = sample.settings ?? undefined;
    const room = roomOf(playersOf(count), settings);
    try {
        const state = { now: 2_000_000, game: definition.restore(copy(saved), room) };
        viewsOf(definition, state.game, count);
        const back = persist(definition, state.game);
        if (Array.isArray(saved.commands) && !(back.commands?.length >= saved.commands.length)) {
            return `操作の記録が減る（${saved.commands.length} → ${back.commands?.length ?? 0}）`;
        }
        if (definition.isOver?.(state.game)) return null;
        if (!advance(definition, state, { random: createSeededRandom(SEED), room })) return '戻したあと、1手も進められない';
        viewsOf(definition, state.game, count);
        return null;
    } catch (error) {
        return `例外：${error.stack?.split('\n').slice(0, 3).join(' ') ?? error}`;
    }
}

export function parseArgs(argv) {
    const args = { make: false, add: false, games: [] };
    for (const arg of argv) {
        if (arg === '--make') args.make = true;
        else if (arg === '--add') args.add = true;
        else if (arg.startsWith('--')) throw new Error(`知らない引数です: ${arg}`);
        else args.games.push(arg);
    }
    if (args.add && !args.games.length) throw new Error('--add はゲームを指定する');
    return args;
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const all = listOnlineGames(join(root, 'games'));
    const unknown = args.games.filter((game) => !all.includes(game));
    if (unknown.length) throw new Error(`オンラインの定義のあるゲームではありません: ${unknown.join(', ')}`);
    const games = args.games.length ? args.games : all;
    const samples = readSamples();
    const failed = [];
    const skipped = [];
    let opened = 0;
    for (const game of games) {
        const definition = await loadDefinition(game);
        if (!definition?.restore || !definition.cpu?.step) {
            skipped.push(`${game}（${definition?.restore ? 'CPU の定義がない' : '保存から戻す定義がない'}）`);
            continue;
        }
        if (args.make || args.add) {
            if (samples[game] && !args.add) continue;
            try {
                (samples[game] ??= []).push(makeSample(definition, { seed: seedOf(game, SEED, samples[game]?.length ?? 0) }));
            } catch (error) {
                if (!samples[game]?.length) delete samples[game];
                failed.push(`${game}：見本を作れない：${error.message}`);
                continue;
            }
        }
        if (!samples[game]) {
            skipped.push(`${game}（見本がない）`);
            continue;
        }
        for (const sample of samples[game]) {
            const reason = checkSample(definition, sample);
            if (reason) failed.push(`${game}（${sample.date} の見本）：${reason}`);
            else opened++;
        }
    }
    if (args.make || args.add) {
        const data = pack(samples);
        mkdirSync(dirname(FIXTURE), { recursive: true });
        writeFileSync(FIXTURE, data);
        console.log(`見本 ${Object.keys(samples).length} 本分・${Math.round(data.length / 1024)}KB：${FIXTURE}`);
    }
    for (const line of failed) console.log(`NG ${line}`);
    if (skipped.length) console.log(`対象外 ${skipped.length} 本：${skipped.join('、')}`);
    console.log(`開けた見本 ${opened}・失敗 ${failed.length}・対象外 ${skipped.length}`);
    if (failed.length) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
