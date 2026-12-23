// 遊んだ履歴（HistoryTable。docs/user-stats.md）を、履歴を残し始める前の数（StatsTable の on|・off|・v|）から補う
//
// 1回ずつの日時は残っていないので、次の決まりで作る（項目には backfilled: true を付け、画面は「補った記録」と出す）
//   - オフライン：そのゲームを実装した日時（games/<g>/package.json を足した最初のコミットの日時）
//   - オンライン：実装した日時から END（2026-12-07 23:59:59 JST）までの一様な乱数（シード付きなので、何度作っても同じ）
//   - 勝ち・負け・引き分け・結果なしの数は、記録の数とちょうど同じ（並びは乱数）
//   - オンラインの相手：人の相手ごとの記録（v|<g>|h|<名前>|p）の回数だけ、その人を相手にする。
//     両方の側に記録がある対戦は、2人の履歴に同じ時刻で入れ、なるべく勝ち↔負け・引き分け↔引き分けを組にする（協力は同じ結果どうし）
//   - 協力のゲーム（定義に coop: true の result があるもの）は coop: true（画面はクリア・失敗と出す）
//   - 最後に遊んだ時刻 t|<g> がまだない利用者・ゲームは、作った中でいちばん新しい時刻を入れる（あれば変えない）
//   - すでに履歴のテーブルにある（補ったのでない）項目の分は、数から引いてから作る（デプロイ後に遊んだ分を重ねない）
//
// 使い方（AWS の資格情報は環境変数 AWS_PROFILE・AWS_REGION などで渡す。aws CLI を使う）
//   node scripts/history-backfill.mjs --dry-run --out <計画の JSON>   StatsTable を読んで計画を作り、まとめを出し、JSON に書く（書き込みはしない）
//   node scripts/history-backfill.mjs --write --plan <計画の JSON>     計画を HistoryTable に書く。sk がもうある項目は飛ばす（途中で止まっても、流し直せば続きから）
//   --stack <名前>（既定 web-games-online）からテーブル名を引く。--stats-table・--history-table で直接も渡せる。--seed <数>・--end <ミリ秒>
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { statsFromItem, nameKey, lastPlayedAttribute } from '../packages/netplay-kit/server/stats.js';
import { historySortKey } from '../packages/netplay-kit/server/play-history.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_END = Date.UTC(2026, 11, 7, 14, 59, 59); // 2026-12-07 23:59:59 JST
export const DEFAULT_SEED = 20261207;

// ===== 乱数（シード付き） =====

export function createRandom(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const hashText = (text) => {
    let h = 2166136261;
    for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0;
    return h;
};

// 名前（ゲーム・利用者）ごとに別の乱数にする（ゲームが増えても、ほかのゲームの並びが変わらない）
const randomFor = (seed, label) => createRandom((seed ^ hashText(label)) >>> 0);

function shuffle(list, random) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

// { plays, wins, losses, draws } → 結果の並び（数はちょうど同じ。勝ち負けの付かない分は null）
export function outcomeList({ plays = 0, wins = 0, losses = 0, draws = 0 }, random) {
    const decided = wins + losses + draws;
    if (decided > plays) throw new Error(`勝ち負けの数（${decided}）が回数（${plays}）より多い`);
    return shuffle([
        ...Array(wins).fill('win'), ...Array(losses).fill('loss'), ...Array(draws).fill('draw'), ...Array(plays - decided).fill(null)
    ], random);
}

// ===== 計画 =====

const blank = () => ({ plays: 0, wins: 0, losses: 0, draws: 0 });
const FIELD = { win: 'wins', loss: 'losses', draw: 'draws' };

// 利用者の項目（StatsTable の USER#…）から、ゲームごとの数：{ online, offline, vs: { 名前: { plays… } }, lastPlayedAt }
// 分ける前の記録（legacy）は、オンラインかが分からないのでオフラインに足す（今の2人にはない）
export function countsOfItem(item) {
    const stats = statsFromItem(item);
    const games = {};
    for (const [game, g] of Object.entries(stats.games)) {
        const offline = { ...g.offline };
        if (g.legacy) for (const field of Object.keys(offline)) offline[field] += g.legacy[field] ?? 0;
        games[game] = {
            online: { ...g.online }, offline,
            vs: Object.fromEntries(g.vs.filter((o) => !o.cpu).map((o) => [o.name, { plays: o.plays, wins: o.wins, losses: o.losses, draws: o.draws }])),
            lastPlayedAt: g.lastPlayedAt
        };
    }
    const key = typeof item.pk === 'string' && item.pk.startsWith('USER#') ? item.pk.slice('USER#'.length) : nameKey(stats.name);
    return { key, name: stats.name || key, games };
}

// すでにある（補ったのでない）履歴の分を、数から引く。引ききれない分は warnings に
export function subtractExisting(user, existing = [], warnings = []) {
    for (const item of existing) {
        if (item.backfilled) continue;
        const g = user.games[item.game];
        const part = g?.[item.mode === 'online' ? 'online' : 'offline'];
        if (!part || part.plays <= 0) {
            warnings.push(`${user.name} ${item.game} ${item.mode}: 履歴のほうが数より多い`);
            continue;
        }
        part.plays -= 1;
        if (FIELD[item.outcome] && part[FIELD[item.outcome]] > 0) part[FIELD[item.outcome]] -= 1;
        for (const opponent of item.opponents ?? []) if (g.vs[opponent]?.plays > 0) g.vs[opponent].plays -= 1;
    }
    return user;
}

// 2人の結果の並びから、同じ対戦にする n 組を選ぶ。なるべく食い違わない組（勝ち↔負け、協力は同じ結果）を先に
function pairOutcomes(mine, theirs, n, { coop, random }) {
    const a = [...mine];
    const b = [...theirs];
    const pairs = [];
    const take = (x, y) => {
        while (pairs.length < n) {
            const i = a.indexOf(x);
            const j = b.indexOf(y);
            if (i < 0 || j < 0) return;
            a.splice(i, 1);
            b.splice(j, 1);
            pairs.push([x, y]);
        }
    };
    const order = coop
        ? [['win', 'win'], ['loss', 'loss'], [null, null]]
        : [['win', 'loss'], ['loss', 'win'], ['draw', 'draw'], [null, null], ['win', null], ['loss', null], [null, 'win'], [null, 'loss']];
    for (const [x, y] of order) take(x, y);
    // 残りは食い違ってもよいので、並びのまま組にする
    while (pairs.length < n && a.length > 0 && b.length > 0) pairs.push([a.shift(), b.shift()]);
    return { pairs: shuffle(pairs, random), restMine: a, restTheirs: b };
}

const randomTime = (random, from, to) => from + Math.floor(random() * Math.max(1, to - from + 1));

// users: countsOfItem の一覧。implementedAt: { ゲーム: ミリ秒 }。coopGames: 協力のゲームの Set
// → { items: [履歴の項目（pk つき）], lastPlayed: [{ key, game, at }], warnings }
export function planBackfill({ users, implementedAt, end = DEFAULT_END, seed = DEFAULT_SEED, coopGames = new Set() }) {
    const items = [];
    const warnings = [];
    const byKey = new Map(users.map((u) => [u.key, u]));
    const keyOfName = (name) => nameKey(name);
    const push = (user, { at, game, mode, outcome, opponents, rid }) => {
        const item = { pk: `USER#${user.key}`, sk: historySortKey(at, game, rid), at, game, mode, outcome, opponents, rid, backfilled: true };
        if (coopGames.has(game)) item.coop = true;
        items.push(item);
    };
    const games = [...new Set(users.flatMap((u) => Object.keys(u.games)))].sort();
    for (const game of games) {
        const start = implementedAt[game];
        if (!Number.isFinite(start)) {
            warnings.push(`${game}: 実装した日時が分からないので飛ばした`);
            continue;
        }
        const coop = coopGames.has(game);
        const onlineFrom = Math.min(start, end);
        // 利用者ごとの、オンラインの結果の並び（まだ使っていない分）と、相手ごとの残りの回数
        const left = new Map();
        for (const user of users) {
            const g = user.games[game];
            if (!g) continue;
            left.set(user.key, {
                outcomes: outcomeList(g.online, randomFor(seed, `${user.key}|${game}|online`)),
                vs: Object.fromEntries(Object.entries(g.vs).map(([name, v]) => [name, v.plays]))
            });
            // オフライン：実装した日時に、回数ぶん
            outcomeList(g.offline, randomFor(seed, `${user.key}|${game}|offline`)).forEach((outcome, index) => {
                push(user, { at: start, game, mode: 'offline', outcome, opponents: [], rid: `backfill:${user.key}:${game}:offline:${index}` });
            });
        }
        // 両方の側に記録がある対戦：2人の履歴に、同じ時刻で入れる
        const pairRandom = randomFor(seed, `${game}|pairs`);
        const sortedKeys = [...left.keys()].sort();
        for (const [i, keyA] of sortedKeys.entries()) {
            for (const keyB of sortedKeys.slice(i + 1)) {
                const a = left.get(keyA);
                const b = left.get(keyB);
                const nameA = byKey.get(keyA).name;
                const nameB = byKey.get(keyB).name;
                const vsAB = Object.entries(a.vs).find(([name]) => keyOfName(name) === keyB);
                const vsBA = Object.entries(b.vs).find(([name]) => keyOfName(name) === keyA);
                if (!vsAB && !vsBA) continue;
                const n = Math.min(vsAB?.[1] ?? 0, vsBA?.[1] ?? 0, a.outcomes.length, b.outcomes.length);
                if ((vsAB?.[1] ?? 0) !== (vsBA?.[1] ?? 0)) warnings.push(`${game}: ${nameA}→${nameB} ${vsAB?.[1] ?? 0}回と ${nameB}→${nameA} ${vsBA?.[1] ?? 0}回が合わない（${n}回を同じ対戦にした）`);
                const { pairs, restMine, restTheirs } = pairOutcomes(a.outcomes, b.outcomes, n, { coop, random: pairRandom });
                a.outcomes = restMine;
                b.outcomes = restTheirs;
                if (vsAB) a.vs[vsAB[0]] -= pairs.length;
                if (vsBA) b.vs[vsBA[0]] -= pairs.length;
                pairs.forEach(([outcomeA, outcomeB], index) => {
                    const at = randomTime(pairRandom, onlineFrom, end);
                    const rid = `backfill:pair:${keyA}|${keyB}:${game}:${index}`;
                    push(byKey.get(keyA), { at, game, mode: 'online', outcome: outcomeA, opponents: [vsAB?.[0] ?? nameB], rid });
                    push(byKey.get(keyB), { at, game, mode: 'online', outcome: outcomeB, opponents: [vsBA?.[0] ?? nameA], rid });
                });
            }
        }
        // 残りのオンライン：相手の記録が残っていればその人、なければ人の相手なし（CPU とだけ・名前のない相手）
        for (const key of sortedKeys) {
            const rest = left.get(key);
            const random = randomFor(seed, `${key}|${game}|online-rest`);
            rest.outcomes.forEach((outcome, index) => {
                const opponents = Object.entries(rest.vs).filter(([, count]) => count > 0).map(([name]) => name);
                for (const name of opponents) rest.vs[name] -= 1;
                push(byKey.get(key), { at: randomTime(random, onlineFrom, end), game, mode: 'online', outcome, opponents, rid: `backfill:${key}:${game}:online:${index}` });
            });
            const unused = Object.entries(rest.vs).filter(([, count]) => count > 0);
            if (unused.length > 0) warnings.push(`${game}: ${byKey.get(key).name} の相手の記録が回数より多い（${unused.map(([n, c]) => `${n} ${c}`).join(', ')}）`);
        }
    }
    items.sort((x, y) => (x.pk < y.pk ? -1 : x.pk > y.pk ? 1 : x.sk < y.sk ? -1 : 1));
    // 最後に遊んだ時刻：まだないものだけ
    const lastPlayed = [];
    for (const user of users) {
        for (const [game, g] of Object.entries(user.games)) {
            if (g.lastPlayedAt) continue;
            const mine = items.filter((item) => item.pk === `USER#${user.key}` && item.game === game);
            if (mine.length > 0) lastPlayed.push({ key: user.key, game, at: Math.max(...mine.map((item) => item.at)) });
        }
    }
    return { items, lastPlayed, warnings };
}

// 利用者ごと・ゲームごとのまとめ（確かめる用）
export function summarizePlan(plan) {
    const users = {};
    for (const item of plan.items) {
        const user = (users[item.pk] ??= { items: 0, from: Infinity, to: -Infinity, games: {} });
        user.items += 1;
        user.from = Math.min(user.from, item.at);
        user.to = Math.max(user.to, item.at);
        const g = (user.games[item.game] ??= { online: { ...blank(), vs: {} }, offline: blank() });
        const part = g[item.mode];
        part.plays += 1;
        if (FIELD[item.outcome]) part[FIELD[item.outcome]] += 1;
        if (item.mode === 'online') for (const name of item.opponents) part.vs[name] = (part.vs[name] ?? 0) + 1;
    }
    return users;
}

// ===== 実装した日時・協力のゲーム =====

export function implementationDates(games, { cwd = root } = {}) {
    const dates = {};
    for (const game of games) {
        const out = execFileSync('git', ['log', '--diff-filter=A', '--format=%aI', '--', `games/${game}/package.json`], { cwd, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
        if (out.length > 0) dates[game] = Date.parse(out[out.length - 1]);
    }
    return dates;
}

export const coopGamesOf = (games, { cwd = root } = {}) => new Set(games.filter((game) => {
    const file = join(cwd, 'games', game, 'server', 'src', 'game-definition.js');
    return existsSync(file) && /coop:\s*true/.test(readFileSync(file, 'utf8'));
}));

// ===== DynamoDB の JSON（aws CLI） =====

export function marshal(value) {
    if (value === null || value === undefined) return { NULL: true };
    if (typeof value === 'string') return { S: value };
    if (typeof value === 'number') return { N: String(value) };
    if (typeof value === 'boolean') return { BOOL: value };
    if (Array.isArray(value)) return { L: value.map(marshal) };
    return { M: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, marshal(v)])) };
}

export function unmarshal(attribute) {
    const [[type, value]] = Object.entries(attribute);
    if (type === 'S') return value;
    if (type === 'N') return Number(value);
    if (type === 'BOOL') return value;
    if (type === 'NULL') return null;
    if (type === 'L') return value.map(unmarshal);
    if (type === 'M') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unmarshal(v)]));
    if (type === 'SS') return value;
    throw new Error(`読めない型: ${type}`);
}

const unmarshalItem = (item) => Object.fromEntries(Object.entries(item).map(([k, v]) => [k, unmarshal(v)]));

function aws(args) {
    return JSON.parse(execFileSync('aws', [...args, '--output', 'json'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }) || 'null');
}

function stackOutputs(stack) {
    const outputs = aws(['cloudformation', 'describe-stacks', '--stack-name', stack, '--query', 'Stacks[0].Outputs']) ?? [];
    const resources = aws(['cloudformation', 'describe-stack-resources', '--stack-name', stack, '--query', "StackResources[?ResourceType=='AWS::DynamoDB::Table'].[LogicalResourceId,PhysicalResourceId]"]) ?? [];
    return { outputs: Object.fromEntries(outputs.map((o) => [o.OutputKey, o.OutputValue])), tables: Object.fromEntries(resources) };
}

const readUsers = (table) => aws(['dynamodb', 'scan', '--table-name', table, '--filter-expression', 'begins_with(pk, :u)', '--expression-attribute-values', JSON.stringify({ ':u': { S: 'USER#' } })])
    .Items.map(unmarshalItem);

const readHistory = (table, key, projection = null) => aws(['dynamodb', 'query', '--table-name', table, '--key-condition-expression', 'pk = :pk',
    '--expression-attribute-values', JSON.stringify({ ':pk': { S: `USER#${key}` } }), ...(projection ? ['--projection-expression', projection] : [])])
    .Items.map(unmarshalItem);

function parseArgs(argv) {
    const args = { mode: 'dry-run', stack: 'web-games-online', seed: DEFAULT_SEED, end: DEFAULT_END };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--dry-run') args.mode = 'dry-run';
        else if (arg === '--write') args.mode = 'write';
        else if (['--out', '--plan', '--stack', '--stats-table', '--history-table'].includes(arg)) args[arg.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[++i];
        else if (arg === '--seed' || arg === '--end') args[arg.slice(2)] = Number(argv[++i]);
        else throw new Error(`知らない引数: ${arg}`);
    }
    return args;
}

const jst = (ms) => new Date(ms + 9 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 16);

async function dryRun(args) {
    if (!args.out) throw new Error('--out <計画の JSON> を指定してください');
    const { outputs, tables } = args.statsTable && args.historyTable !== undefined ? { outputs: {}, tables: {} } : stackOutputs(args.stack);
    const statsTable = args.statsTable ?? tables.StatsTable;
    const historyTable = args.historyTable ?? outputs.HistoryTableName ?? tables.HistoryTable ?? null;
    const raw = readUsers(statsTable);
    const warnings = [];
    const users = raw.map((item) => {
        const user = countsOfItem(item);
        // 履歴のテーブルがもうあれば、そこにある（補ったのでない）分を引く
        if (historyTable) subtractExisting(user, readHistory(historyTable, user.key), warnings);
        return user;
    });
    const games = [...new Set(users.flatMap((u) => Object.keys(u.games)))].sort();
    const plan = planBackfill({ users, implementedAt: implementationDates(games), coopGames: coopGamesOf(games), end: args.end, seed: args.seed });
    plan.warnings.unshift(...warnings);
    const summary = summarizePlan(plan);
    console.log(`StatsTable: ${statsTable}  HistoryTable: ${historyTable ?? '（まだない）'}  シード ${args.seed}  終わり ${jst(args.end)} JST`);
    for (const [pk, user] of Object.entries(summary)) {
        console.log(`\n${pk}  ${user.items} 件  ${jst(user.from)} 〜 ${jst(user.to)} JST`);
        for (const [game, g] of Object.entries(user.games)) {
            const part = (p) => `${p.plays}回 ${p.wins}勝${p.losses}敗${p.draws}分`;
            const vs = Object.entries(g.online.vs).map(([n, c]) => `${n} ${c}`).join(', ');
            console.log(`  ${game.padEnd(18)} オンライン ${part(g.online)}${vs ? `（相手 ${vs}）` : ''}  オフライン ${part(g.offline)}`);
        }
    }
    console.log(`\n最後に遊んだ時刻を入れる（t| がないもの）: ${plan.lastPlayed.length} 件`);
    for (const warning of plan.warnings) console.warn(`注意: ${warning}`);
    mkdirSync(dirname(args.out), { recursive: true });
    writeFileSync(args.out, `${JSON.stringify({ createdAt: new Date().toISOString(), statsTable, seed: args.seed, end: args.end, ...plan }, null, 1)}\n`);
    console.log(`\n計画: ${args.out}（${plan.items.length} 件。書くには --write --plan ${args.out}）`);
}

async function write(args) {
    if (!args.plan) throw new Error('--plan <計画の JSON> を指定してください');
    const plan = JSON.parse(readFileSync(args.plan, 'utf8'));
    const { outputs, tables } = args.historyTable && args.statsTable ? { outputs: {}, tables: {} } : stackOutputs(args.stack);
    const historyTable = args.historyTable ?? outputs.HistoryTableName ?? tables.HistoryTable;
    const statsTable = args.statsTable ?? plan.statsTable ?? tables.StatsTable;
    if (!historyTable) throw new Error('HistoryTable がまだありません（先にデプロイする）');
    // もうある sk は飛ばす（流し直せば続きから）
    const keys = [...new Set(plan.items.map((item) => item.pk.slice('USER#'.length)))];
    const existing = new Set(keys.flatMap((key) => readHistory(historyTable, key, 'pk, sk').map((item) => `${item.pk}\n${item.sk}`)));
    const todo = plan.items.filter((item) => !existing.has(`${item.pk}\n${item.sk}`));
    console.log(`${plan.items.length} 件のうち、もうある ${plan.items.length - todo.length} 件を飛ばし、${todo.length} 件を書きます（${historyTable}）`);
    for (let i = 0; i < todo.length; i += 25) {
        let requests = { [historyTable]: todo.slice(i, i + 25).map((item) => ({ PutRequest: { Item: marshal(item).M } })) };
        for (let attempt = 0; attempt < 8 && Object.keys(requests).length > 0; attempt++) {
            const result = aws(['dynamodb', 'batch-write-item', '--request-items', JSON.stringify(requests)]);
            requests = result?.UnprocessedItems ?? {};
            if (Object.keys(requests).length > 0) await new Promise((resolve) => setTimeout(resolve, 200 * 2 ** attempt));
        }
        if (Object.keys(requests).length > 0) throw new Error('書ききれなかった項目があります。流し直してください');
        console.log(`  ${Math.min(i + 25, todo.length)} / ${todo.length}`);
    }
    // 最後に遊んだ時刻：まだないときだけ入れる（if_not_exists）
    for (const { key, game, at } of plan.lastPlayed) {
        aws(['dynamodb', 'update-item', '--table-name', statsTable, '--key', JSON.stringify({ pk: { S: `USER#${key}` } }),
            '--update-expression', 'SET #t = if_not_exists(#t, :at)',
            '--expression-attribute-names', JSON.stringify({ '#t': lastPlayedAttribute(game) }),
            '--expression-attribute-values', JSON.stringify({ ':at': { N: String(at) } })]);
    }
    console.log(`最後に遊んだ時刻（なければ）: ${plan.lastPlayed.length} 件。終わりました`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const args = parseArgs(process.argv.slice(2));
    await (args.mode === 'write' ? write(args) : dryRun(args));
}
