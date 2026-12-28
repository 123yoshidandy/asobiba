// CPU の強さの段の差を、全ゲームで測る：「つよい対ふつう」「ふつう対やさしい」の勝率を1つの表にする
// 使い方: node scripts/cpu-strength.mjs [ゲーム…] [--seconds 30] [--max 200] [--jobs 3] [--shard 1/8] [--out <フォルダ>]
//         node scripts/cpu-strength.mjs --report <フォルダ>   分けて流した results.json を集めて表にする
// - 対局は各ゲームの scripts/cpu-match.mjs の runMatches（席ごとの強さ・初めの手のばらし方は、ゲームが持つ）を少しずつ呼ぶ。
//   論理パズル（puzzle-kit）は、CPU の解く時間の早解きで比べる
// - 1つの組は --seconds か --max 局まで。40局に満たなければ「局数が足りない」
// - 続きの対局を打てるように、runMatches は開始番号（seedBase）を受け取ること。受け取らないものは、同じ対局の繰り返しになるので対象外にする
// - 3人以上は、強い方を1席おき（奇数は1席）に座らせ、勝ちの取り分を人数で割った期待の値と比べる
// - 知らせるだけで、差が小さくても終了コードは0。CI（cpu-strength.yml）で手で流す
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { listGames } from './lib/games.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const gamesDir = join(root, 'games');

export const PAIRS = [['strong', 'normal'], ['normal', 'easy']];
export const MIN_GAMES = 40;
// 2人に直した勝率で 55%・60%（期待の値との比で 1.1・1.2）に満たなければ「差が小さい」
export const NEED = { strong: 1.1, normal: 1.2 };
const SEATS = { mahjong: 4, whist: 4 }; // 最少の人数では runMatches の席が合わないゲーム
const MARK = '@@';

// runMatches の引数の名前（先頭の { … } の中）。関数の文字列から読む
export function paramsOf(source) {
    const start = source.indexOf('{');
    let depth = 0;
    let part = '';
    const names = [];
    for (let i = start; i < source.length; i++) {
        const ch = source[i];
        if ('{[('.includes(ch)) {
            if (depth++ === 0) continue;
        } else if ('}])'.includes(ch) && --depth === 0) break;
        if (depth === 1 && ch === ',') {
            names.push(part);
            part = '';
        } else part += ch;
    }
    names.push(part);
    return names.map((name) => name.split(/[=:]/)[0].trim()).filter(Boolean);
}

export function modeOf(params) {
    if (params.includes('factions')) return 'factions';
    if (params.includes('a') && params.includes('b')) return 'ab';
    if (params.includes('profiles') || params.includes('levels')) return 'seats';
    return null;
}

// runMatches で測れないわけ。測れるなら null
export function skipReason(params) {
    if (!modeOf(params)) return `runMatches で強さを席ごとに指定できない（${params.join('・')}）`;
    if (!params.includes('seedBase')) return 'runMatches が開始番号（seedBase）を受け取らない';
    return null;
}

export function lineupOf(count, a, b) {
    return Array.from({ length: count }, (_, i) => ((count % 2 === 0 ? i % 2 === 0 : i === 0) ? a : b));
}

// runMatches の結果から、強い方の取り分（win）・全体（total）・終わった局数（games）を取り出す。読めない形なら null
export function readResult(result, { mode, lineup, a, played }) {
    const draws = typeof result?.draws === 'number' ? result.draws : 0;
    const unfinished = (Number(result?.stuck) || 0) + (Number(result?.long) || 0);
    const games = typeof result?.finished === 'number' ? result.finished : played - unfinished;
    if (mode === 'ab') {
        if (typeof result?.winsA !== 'number' || typeof result?.winsB !== 'number') return null;
        return { win: result.winsA + draws / 2, total: result.winsA + result.winsB + draws, games };
    }
    const wins = result?.wins;
    if (!Array.isArray(wins) || wins.length !== lineup.length || !wins.every(Number.isFinite)) return null;
    const expected = lineup.filter((level) => level === a).length / lineup.length;
    const win = wins.reduce((sum, value, i) => sum + (lineup[i] === a ? value : 0), 0);
    return { win: win + draws * expected, total: wins.reduce((sum, value) => sum + value, 0) + draws, games };
}

// 勝率のおおよその幅（95%、ウィルソンの区間）
export function wilson(share, games, z = 1.96) {
    if (!(games > 0)) return [0, 1];
    const base = 1 + (z * z) / games;
    const mid = (share + (z * z) / (2 * games)) / base;
    const half = (z * Math.sqrt((share * (1 - share)) / games + (z * z) / (4 * games * games))) / base;
    return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

// status：reversed（逆転）・small（差が小さい）・short（局数が足りない）・ok。sure は、幅を見ても偶然ではなさそう
export function judge({ share, expected, games, a }) {
    const [low, high] = wilson(share, games);
    const need = expected * NEED[a];
    if (!(games >= MIN_GAMES)) return { status: 'short', low, high, sure: false };
    if (share < expected) return { status: 'reversed', low, high, sure: high < expected };
    if (share < need) return { status: 'small', low, high, sure: high < need };
    return { status: 'ok', low, high, sure: low > expected };
}

// ---- 子のプロセス：1つのゲームの1つの組を打ち、途中の集計を1行ずつ出す

async function seatsPlayer(game, a, b) {
    const file = join(gamesDir, game, 'scripts', 'cpu-match.mjs');
    const { runMatches } = await import(pathToFileURL(file).href);
    const params = paramsOf(runMatches.toString());
    const mode = modeOf(params);
    const reason = skipReason(params);
    if (reason) return { skip: reason };
    if (mode === 'factions') return factionPlayer(runMatches, a, b);
    let count = 2;
    if (mode === 'seats') {
        const { loadDefinition } = await import('./dev-online.mjs');
        const definition = await loadDefinition(game);
        count = SEATS[game] ?? Math.max(2, definition?.minPlayers ?? 2);
    }
    const lineup = lineupOf(count, a, b);
    return {
        batch: count,
        expected: lineup.filter((level) => level === a).length / count,
        async play(done) {
            // a・b で指定するゲームには、席ごとの並びを渡さない（levels が別の意味のことがある）
            const seats = mode === 'ab' ? {} : { profiles: lineup, levels: lineup, count };
            const result = await runMatches({ games: count, a, b, ...seats, seedBase: 1 + done });
            return readResult(result, { mode, lineup, a, played: count });
        }
    };
}

// 陣営で対戦するゲーム（root）：強さは陣営の名前ごとに渡し、勝ち数も陣営ごとに返る。
// 陣営の有利・不利がならされるように、同じシードで強い方の陣営を入れ替えて2局ずつ打つ
export function factionPlayer(runMatches, a, b, factions = ['marquise', 'eyrie']) {
    return {
        batch: factions.length,
        expected: 1 / factions.length,
        async play(done) {
            const sum = { win: 0, total: 0, games: 0 };
            for (const strong of factions) {
                const levels = Object.fromEntries(factions.map((f) => [f, f === strong ? a : b]));
                const result = await runMatches({ games: 1, factions, levels, seedBase: 1 + done / factions.length });
                sum.win += result.wins[strong];
                sum.total += factions.reduce((total, f) => total + result.wins[f], 0);
                sum.games += result.finished;
            }
            return sum;
        }
    };
}

async function puzzlePlayer(game, a, b) {
    const load = (file) => import(pathToFileURL(join(gamesDir, game, 'public', 'js', file)).href);
    const { DIFFICULTIES } = await load('puzzles/registry.js');
    const { cpuDurations } = await load('cpu-player.js');
    const { planSet, buildPuzzle } = await load('puzzle-set.js');
    const { createRandom } = await load('random.js');
    const difficulty = (DIFFICULTIES[1] ?? DIFFICULTIES[0]).id;
    const random = createRandom(42);
    return {
        batch: 4,
        expected: 0.5,
        async play() {
            let win = 0;
            for (let i = 0; i < 4; i++) {
                const set = planSet({ seed: Math.floor(random() * 2 ** 31), difficulty, count: 3 }).map(buildPuzzle);
                const [x, y] = [a, b].map((level) => cpuDurations(set, level, random).reduce((sum, ms) => sum + ms, 0));
                win += x < y ? 1 : x === y ? 0.5 : 0;
            }
            return { win, total: 4, games: 4 };
        }
    };
}

export function kindOf(game) {
    const file = join(gamesDir, game, 'scripts', 'cpu-match.mjs');
    if (!existsSync(file)) return { skip: 'cpu-match がない' };
    const source = readFileSync(file, 'utf8');
    if (source.includes('puzzle-kit/tools/cpu-match')) return { kind: 'puzzle' };
    // runMatches を出していないものは、読み込むだけで対局が始まることがあるので、読み込まない
    if (!/export\s+(async\s+)?function\s+runMatches\b/.test(source)) return { skip: 'cpu-match が runMatches を出していない' };
    return { kind: 'seats' };
}

async function child(game, a, b, max) {
    const send = (data) => process.stdout.write(`${MARK}${JSON.stringify(data)}\n`);
    const player = await (kindOf(game).kind === 'puzzle' ? puzzlePlayer : seatsPlayer)(game, a, b);
    if (player.skip) return send({ skip: player.skip });
    const sum = { win: 0, total: 0, games: 0, expected: player.expected };
    for (let done = 0; done < max; done += player.batch) {
        const part = await player.play(done);
        if (!part) return send({ skip: 'runMatches の結果から勝ち数を読めない' });
        sum.win += part.win;
        sum.total += part.total;
        sum.games += part.games;
        send(sum);
    }
}

// ---- 親：子を時間の上限つきで流す

function measure(game, [a, b], { seconds, max }) {
    return new Promise((done) => {
        const started = Date.now();
        const proc = spawn(process.execPath, [fileURLToPath(import.meta.url), '--child', game, a, b, String(max)], { stdio: ['ignore', 'pipe', 'pipe'] });
        let buffer = '';
        let last = null;
        let error = '';
        proc.stdout.on('data', (chunk) => {
            buffer += chunk;
            const lines = buffer.split('\n');
            buffer = lines.pop();
            for (const line of lines) if (line.startsWith(MARK)) last = JSON.parse(line.slice(MARK.length));
        });
        proc.stderr.on('data', (chunk) => { error = (error + chunk).slice(-2000); });
        let timeout = false;
        const timer = setTimeout(() => { timeout = true; proc.kill('SIGKILL'); }, seconds * 1000);
        proc.on('close', (code) => {
            clearTimeout(timer);
            const base = { game, a, b, seconds: Math.round((Date.now() - started) / 1000) };
            if (last?.skip) return done({ ...base, status: 'skip', reason: last.skip });
            if (code !== 0 && !timeout) {
                const reason = error.split('\n').find((line) => /Error/.test(line)) ?? `終了コード ${code}`;
                return done({ ...base, status: 'error', reason: reason.trim().slice(0, 200) });
            }
            const share = last?.total > 0 ? last.win / last.total : 0;
            const expected = last?.expected ?? 0.5;
            const games = last?.games ?? 0;
            done({ ...base, share, expected, games, ...judge({ share, expected, games, a }) });
        });
    });
}

const LABEL = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
const STATUS = { reversed: '逆転', small: '差が小さい', short: '局数が足りない', error: 'エラー', ok: 'OK' };
const ORDER = Object.keys(STATUS);
const percent = (value) => `${Math.round(value * 100)}%`;

export function formatMarkdown(results) {
    const measured = results.filter((r) => r.status !== 'skip')
        .sort((x, y) => ORDER.indexOf(x.status) - ORDER.indexOf(y.status) || Number(y.sure) - Number(x.sure) || (x.share / x.expected || 0) - (y.share / y.expected || 0) || x.game.localeCompare(y.game));
    const count = (status) => measured.filter((r) => r.status === status).length;
    const lines = [
        '## CPU の強さの段の差',
        '',
        `組の数 ${measured.length}：${ORDER.map((s) => `${STATUS[s]} ${count(s)}`).join('・')}`,
        '勝率は引き分けを半分。幅は95%。「確か」は、幅を見ても偶然ではなさそうなもの。',
        '',
        '| ゲーム | 組 | 判定 | 勝率 | 幅 | 期待の値 | 比 | 局数 | 秒 |',
        '|---|---|---|---|---|---|---|---|---|'
    ];
    for (const r of measured) {
        const pair = `${LABEL[r.a]}対${LABEL[r.b]}`;
        lines.push(r.status === 'error'
            ? `| ${r.game} | ${pair} | エラー：${r.reason.replaceAll('|', '／')} | | | | | | ${r.seconds} |`
            : `| ${r.game} | ${pair} | ${STATUS[r.status]}${r.sure && r.status !== 'ok' ? '（確か）' : ''} | ${percent(r.share)} | ${percent(r.low)}〜${percent(r.high)} | ${percent(r.expected)} | ${(r.share / r.expected).toFixed(2)} | ${r.games} | ${r.seconds} |`);
    }
    const reasons = new Map();
    for (const r of results.filter((x) => x.status === 'skip')) {
        if (!reasons.has(r.reason)) reasons.set(r.reason, new Set());
        reasons.get(r.reason).add(r.game);
    }
    if (reasons.size) {
        lines.push('', '### 対象外', '');
        for (const [reason, games] of reasons) lines.push(`- ${reason}（${games.size}本）：${[...games].join(' ')}`);
    }
    return lines.join('\n');
}

export function parseArgs(argv) {
    const args = { games: [], seconds: 30, max: 200, jobs: 3, shard: null, out: null, report: null };
    const rest = [...argv];
    while (rest.length > 0) {
        const arg = rest.shift();
        if (['--seconds', '--max', '--jobs'].includes(arg)) {
            const value = Number(rest.shift());
            if (!(value > 0)) throw new Error(`${arg} は正の数`);
            args[arg.slice(2)] = value;
        } else if (arg === '--out' || arg === '--report') args[arg.slice(2)] = rest.shift();
        else if (arg === '--shard') {
            const [index, total] = rest.shift().split('/').map(Number);
            if (!(index >= 1 && index <= total)) throw new Error('--shard は 1/8 のように書く');
            args.shard = { index, total };
        } else if (arg.startsWith('--')) throw new Error(`知らない引数です: ${arg}`);
        else args.games.push(arg);
    }
    return args;
}

async function main() {
    const argv = process.argv.slice(2);
    if (argv[0] === '--child') return child(argv[1], argv[2], argv[3], Number(argv[4]));
    const args = parseArgs(argv);
    if (args.report) {
        const results = readdirSync(args.report, { recursive: true })
            .filter((name) => String(name).endsWith('results.json'))
            .flatMap((name) => JSON.parse(readFileSync(join(args.report, String(name)), 'utf8')).results);
        return console.log(formatMarkdown(results));
    }
    const all = listGames(gamesDir);
    const unknown = args.games.filter((game) => !all.includes(game));
    if (unknown.length) throw new Error(`ゲームがありません: ${unknown.join(', ')}`);
    const games = (args.games.length ? args.games : all).filter((_, i) => !args.shard || i % args.shard.total === args.shard.index - 1);
    const results = [];
    const jobs = [];
    for (const game of games) {
        const { skip } = kindOf(game);
        if (skip) results.push({ game, status: 'skip', reason: skip });
        else for (const pair of PAIRS) jobs.push([game, pair]);
    }
    let next = 0;
    const worker = async () => {
        while (next < jobs.length) {
            const result = await measure(...jobs[next++], args);
            results.push(result);
            console.error(`${result.game} ${result.a}/${result.b} ${result.status}${result.games === undefined ? `：${result.reason}` : ` ${percent(result.share)}（${result.games}局）`} ${result.seconds}秒`);
        }
    };
    await Promise.all(Array.from({ length: args.jobs }, worker));
    console.log(formatMarkdown(results));
    if (args.out) {
        mkdirSync(args.out, { recursive: true });
        writeFileSync(join(args.out, 'results.json'), JSON.stringify({ results }, null, 1));
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
