// ゲームをまたいだ決まりを確かめる（同じサイトに並べるため）
// - service worker のキャッシュの名前が、ゲームどうしで重ならない
// - service worker が、ほかのゲームのキャッシュを消さない（自分の名前の頭のものだけ消す）
// - 保存の名前（localStorage）の頭が、ゲームどうしで重ならない
// - 入口のページの検索・絞り込みに使う情報（人数・原題・ジャンル）がそろっている（scripts/portal/metadata.mjs）。
//   遊ぶ時間・難しさは、書き方の誤りだけを落とし、書いていないものは警告として出す
// - 共通の部品の写し（lock を持つ全部品。下の COPIED_PARTS）が、同期したときのまま、元と同じ（packages/<部品>/scripts/sync.mjs の copyProblems）
//   netplay-kit だけは、手で直されていないかだけを見る（版が古いだけなら通す）
//   部品を足したら、COPIED_PARTS に1行足す（CI の test.yml に個別のステップは要らない）
// - ゲームの標準（docs/standards.md）の必須の項目を満たし、宣言に誤りがない（scripts/standards.mjs の checkRequired）
//   公開（pages.yml）では --skip-standards を付けて、この確認だけを省く（標準の欠けで公開を止めない）
// 使い方: node scripts/check-games.mjs [--skip-standards]
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { listGames, publicDirOf } from './lib/games.mjs';
import { gameMetadata } from './portal/metadata.mjs';
import * as sound from '../packages/sound/scripts/sync.mjs';
import * as motion from '../packages/motion/scripts/sync.mjs';
import * as helpTabs from '../packages/help-tabs/scripts/sync.mjs';
import * as clock from '../packages/clock/scripts/sync.mjs';
import * as random from '../packages/random/scripts/sync.mjs';
import * as cpuLevel from '../packages/cpu-level/scripts/sync.mjs';
import * as storage from '../packages/storage/scripts/sync.mjs';
import * as pwa from '../packages/pwa/scripts/sync.mjs';
import * as reviewKit from '../packages/review-kit/scripts/sync.mjs';
import * as uiParts from '../packages/ui-parts/scripts/sync.mjs';
import { problems as triathlonEventProblems } from '../games/puzzle-triathlon/scripts/sync-events.mjs';
import { precacheProblems, updatePrecache } from '../packages/pwa/tools/precache.mjs';
import * as puzzleKit from '../packages/puzzle-kit/scripts/sync.mjs';
import * as netplayKit from '../packages/netplay-kit/scripts/sync.mjs';
import * as soloRaceKit from '../packages/solo-race-kit/scripts/sync.mjs';
import * as shellKit from '../packages/shell-kit/scripts/sync.mjs';
import * as lineKit from '../packages/line-kit/scripts/sync.mjs';
import * as controllerKit from '../packages/controller-kit/scripts/sync.mjs';
import { checkRequired, readServiceWorker, storagePrefixes } from './standards.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// 写しを持つ共通の部品の一覧（ここが1か所）。<部品>.lock.json を持つゲームは、写しが元と同じかを確かめる
// （sync は、それぞれの packages/<部品>/scripts/sync.mjs。LOCK_FILE と copyProblems を export している）
const COPIED_PARTS = [
    { pkg: 'sound', label: 'BGM のエンジンの写し', sync: sound },
    { pkg: 'motion', label: '動きの部品の写し', sync: motion },
    { pkg: 'help-tabs', label: '遊び方のタブの部品の写し', sync: helpTabs },
    { pkg: 'clock', label: '対局時計の写し', sync: clock },
    { pkg: 'random', label: '乱数の写し', sync: random },
    { pkg: 'cpu-level', label: 'CPU の強さの読み替えの写し', sync: cpuLevel },
    { pkg: 'review-kit', label: '手順の見返しの部品の写し', sync: reviewKit },
    { pkg: 'ui-parts', label: '画面の小さな部品の写し', sync: uiParts },
    { pkg: 'storage', label: '保存（localStorage）の部品の写し', sync: storage },
    { pkg: 'pwa', label: 'PWA の写し', sync: pwa },
    { pkg: 'puzzle-kit', label: 'パズルの部品の写し', sync: puzzleKit },
    { pkg: 'netplay-kit', label: 'オンライン対戦の部品の写し', sync: netplayKit },
    { pkg: 'solo-race-kit', label: 'ひとり用ゲームのオンライン対戦（同じ盤で競う）の部品の写し', sync: soloRaceKit },
    { pkg: 'shell-kit', label: '画面の流れの土台の写し', sync: shellKit },
    { pkg: 'line-kit', label: '盤の並べ物の部品の写し', sync: lineKit },
    { pkg: 'controller-kit', label: 'ローカル対戦の進行役の部品の写し', sync: controllerKit }
];

// 部品の写しの先頭の1行（各部品の sync が付ける）：「// packages/<部品> <版> からコピーしたファイル。…」
// netplay-kit だけは「packages/」が付かない：「// netplay-kit <版>（<commit>）からコピーしたファイル。…」
export const COPIED_HEADER = /^\/\/ (?:packages\/)?([\w-]+) \S+?\s?からコピーしたファイル/;

// netplay/ は netplay-kit のクライアントの写し。使い方の例に、ほかのゲームの保存の名前が書いてあるので読まない
// （保存の名前の検査では読まない。コピーした印の検査では、netplay/ の下も読む）
const NETPLAY_DIR = 'netplay';

const listFiles = (dir, skipDirs = ['node_modules', NETPLAY_DIR]) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return skipDirs.includes(entry.name) ? [] : listFiles(path, skipDirs);
    return /\.(m?js|html)$/.test(entry.name) ? [path] : [];
});

export { listGames };

// sw.js を、service worker と同じように（importScripts で sw-core.js などを同じ場所に読み込んで）評価して、構文エラー・二重宣言（const の再宣言）を見つける。
// ここでは動かさない（イベントの登録だけで、中身は走らない）。問題がなければ null、あれば理由の文字列
export const serviceWorkerSyntaxProblem = (publicDir) => {
    const context = vm.createContext({});
    const load = (file) => vm.runInContext(readFileSync(join(publicDir, file), 'utf8'), context, { filename: file });
    Object.assign(context, {
        self: { addEventListener: () => {}, skipWaiting: () => {}, clients: { claim: () => {} } },
        importScripts: (...files) => files.forEach(load)
    });
    try {
        load('sw.js');
        return null;
    } catch (error) {
        return `${error?.name ?? 'Error'}: ${error?.message ?? error}`;
    }
};

// 決まりに反する点を、1行ずつの文の配列で返す（空なら問題なし）
// ゲームごとの gameMetadata（公開する JS を全部読むので、1回だけ読んで使い回す）
export const readMetadata = (gamesDir, games) => new Map(games.map((game) => [game, gameMetadata(gamesDir, game)]));

// テストの書き方が、package.json の test で流す道具（vitest か node --test）と合っているか（違うと、中身が通っていても「テストがない」で落ちる）
export function testRunnerProblem(script, name, source) {
    const [wanted, wrong] = /\bvitest\b/.test(script ?? '') ? ['vitest', 'node:test'] : ['node:test', 'vitest'];
    return new RegExp(`from ['"]${wrong}['"]`).test(source) ? `test/${name} が ${wrong} を使っている（package.json の test に合わせて ${wanted} を使う）` : null;
}
function testRunnerProblems(gameDir) {
    const testDir = join(gameDir, 'test');
    if (!existsSync(testDir)) return [];
    const script = JSON.parse(readFileSync(join(gameDir, 'package.json'), 'utf8')).scripts?.test;
    return readdirSync(testDir).filter((name) => /\.test\.m?js$/.test(name))
        .map((name) => testRunnerProblem(script, name, readFileSync(join(testDir, name), 'utf8'))).filter(Boolean);
}

export function checkGames(gamesDir, games = listGames(gamesDir), { standards = true, metas = readMetadata(gamesDir, games) } = {}) {
    const errors = [];
    const owners = { cache: new Map(), storage: new Map() };
    const claim = (kind, key, game) => {
        const owner = owners[kind].get(key);
        if (owner && owner !== game) errors.push(`${kind} の名前「${key}」が ${owner} と ${game} で重なる`);
        owners[kind].set(key, game);
    };
    for (const game of games) {
        for (const error of metas.get(game).errors) errors.push(`${game}: ${error}`);
        // 公開するファイルは public/ に置く（build-site などは public/ だけを見る）
        const publicDir = publicDirOf(gamesDir, game);
        if (!existsSync(publicDir)) errors.push(`${game}: public/ がない（公開するファイルは public/ に置く）`);
        // テストの設定は、直下の vitest.base.js を使う（共通の設定が効かなくなるのを防ぐ）
        const vitestConfig = join(gamesDir, game, 'vitest.config.js');
        if (existsSync(vitestConfig) && !/^import .+ from '\.\.\/\.\.\/vitest\.base\.js';/m.test(readFileSync(vitestConfig, 'utf8'))) {
            errors.push(`${game}: vitest.config.js が直下の vitest.base.js を import していない`);
        }
        for (const problem of testRunnerProblems(join(gamesDir, game))) errors.push(`${game}: ${problem}`);
        // 共通の部品の写しは、同期したときのまま、元と同じであること
        for (const { pkg, label, sync } of COPIED_PARTS) {
            if (existsSync(join(gamesDir, game, sync.LOCK_FILE))) {
                for (const problem of sync.copyProblems(join(gamesDir, game))) errors.push(`${game}: ${label}が packages/${pkg} と違う（${problem}）。node packages/${pkg}/scripts/sync.mjs ${game} で同期する`);
            }
        }
        // BGM のエンジンの写しは、lock がないのも誤り（全ゲームが持つ）
        if (existsSync(join(gamesDir, game, 'public/js/sound/engine.js')) && !existsSync(join(gamesDir, game, sound.LOCK_FILE))) {
            errors.push(`${game}: BGM のエンジンの写しに ${sound.LOCK_FILE} がない`);
        }
        const swPath = join(publicDir, 'sw.js');
        if (existsSync(swPath)) {
            const sw = readServiceWorker(publicDir);
            const cache = sw.match(/const CACHE = '([^']+)'/)?.[1];
            if (!cache) errors.push(`${game}: sw.js にキャッシュの名前（const CACHE）がない`);
            else claim('cache', cache.replace(/\d+$/, ''), game);
            if (/caches\.delete/.test(sw) && !/key\.startsWith\(CACHE_PREFIX\)/.test(sw)) {
                errors.push(`${game}: sw.js が、ほかのゲームのキャッシュまで消すおそれがある`);
            }
            // sw.js と importScripts で読む本体が、構文エラー・二重宣言なく読み込めること（失敗すると service worker が入らず、オフラインで開けない）
            const syntaxProblem = serviceWorkerSyntaxProblem(publicDir);
            if (syntaxProblem) errors.push(`${game}: sw.js が service worker として読み込めない（${syntaxProblem}）`);
            // 先読みの一覧が public/ の実際のファイルと合っていること（足りないと、オンライン対戦の画面などがオフラインで開けない。余計だと、install が失敗する）
            const precache = precacheProblems(publicDir);
            for (const problem of precache) errors.push(`${game}: ${problem}。node packages/pwa/tools/precache.mjs games/${game} で作り直す`);
            // puzzle-kit のゲームは、テスト（test/pwa.test.js）が並び順まで見るので、ここでも知らせる
            if (precache.length === 0 && existsSync(join(gamesDir, game, 'puzzle-kit.lock.json')) && !updatePrecache(join(gamesDir, game), { check: true })) {
                errors.push(`${game}: sw.js の PRECACHE の並びが古い。node packages/pwa/tools/precache.mjs games/${game} で作り直す`);
            }
        }
        // 保存の名前は「頭.残り」の形で書く決まり。頭を集めて、ほかのゲームと重ならないかを見る
        // あわせて、先頭に「packages/<部品> からコピーしたファイル」の印があるのに、その部品の lock がないものは誤り（手で写すと、以後の部品の直しから外れる）
        for (const file of existsSync(publicDir) ? listFiles(publicDir, ['node_modules']) : []) {
            const text = readFileSync(file, 'utf8');
            const copiedFrom = COPIED_HEADER.exec(text.slice(0, 200))?.[1];
            const part = COPIED_PARTS.find(({ pkg }) => pkg === copiedFrom);
            if (part && !existsSync(join(gamesDir, game, part.sync.LOCK_FILE))) {
                errors.push(`${game}: ${relative(join(gamesDir, game), file)} は packages/${part.pkg} からコピーした印があるのに、${part.sync.LOCK_FILE} がない。node packages/${part.pkg}/scripts/sync.mjs ${game} で同期する`);
            }
            if (relative(publicDir, file).split(sep).includes(NETPLAY_DIR)) continue;
            for (const prefix of storagePrefixes(text)) claim('storage', prefix, game);
        }
    }

    // ゲームの標準の必須の項目（docs/standards.md）
    if (standards) errors.push(...checkRequired(gamesDir, games, metas));
    // 種目の写しは、このリポジトリの games/ のときだけ見る（試験用の一時フォルダには puzzle-triathlon がない）
    if (games.includes('puzzle-triathlon') && gamesDir === join(root, 'games')) errors.push(...triathlonEventErrors());
    return errors;
}

// puzzle-triathlon の種目の写し（public/js/puzzles/<id>/）が、元のゲームと同じか。元のゲームだけを直すと、変更の選び方ではトライアスロンのテストが選ばれないので、ここで毎回見る
// 食い違うときは `node games/puzzle-triathlon/scripts/sync-events.mjs` で同期する
export const triathlonEventErrors = (find = triathlonEventProblems) => find().map((line) => `puzzle-triathlon: ${line}`);

// 落とすまではしないが、知らせること（入口のページの情報の、まだ書いていない項目）
export const metadataWarnings = (gamesDir, games = listGames(gamesDir), metas = readMetadata(gamesDir, games)) => games
    .flatMap((game) => metas.get(game).warnings.map((warning) => `${game}: ${warning}`));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const gamesDir = join(root, 'games');
    const games = listGames(gamesDir);
    const standards = !process.argv.includes('--skip-standards');
    const metas = readMetadata(gamesDir, games);
    const warnings = metadataWarnings(gamesDir, games, metas);
    if (warnings.length > 0) console.warn(`警告（落とさない）:\n${warnings.join('\n')}`);
    const errors = checkGames(gamesDir, games, { standards, metas });
    if (errors.length > 0) {
        console.error(errors.join('\n'));
        process.exit(1);
    }
    console.log(`${games.length} 本のキャッシュと保存の名前に重なりはなく、入口のページの情報${standards ? 'と、標準の必須の項目' : ''}もそろっています`);
}
