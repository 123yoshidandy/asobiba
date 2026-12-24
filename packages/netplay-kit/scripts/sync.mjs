#!/usr/bin/env node
/**
 * netplay-kit の画面側のファイルを、各ゲームのリポジトリにコピーする（コピーして同期）
 * サーバー側は写さない（ゲームは workspace の netplay-kit を import し、esbuild でまとめる）
 *
 *   node scripts/sync.mjs <ゲームのリポジトリ> [--client-dir js/netplay] [--client-only] [--stats-only] [--force] [--allow-dirty]
 *     画面用のファイルを決まったフォルダにコピーし、netplay-kit.lock.json（版・コミット・各ファイルの sha256。serverDir は null）を置く
 *     --client-only は、指定してもしなくても同じ（前の使い方のために受け付ける）
 *     --stats-only はオンライン対戦のないゲーム向けで、記録の送信に要るファイルだけを写す（ロビーは写さない。lock に残り、次の同期も同じ）
 *     コピー先が手で直されていたら、上書きせずに止める（--force で上書きする）
 *     netplay-kit の配るファイルにコミットしていない変更があれば止める（作業中のコードを配らないように。--allow-dirty で同期する）
 *
 *   node scripts/sync.mjs check <ゲームのリポジトリ>
 *     コピー先が手で直されていないかを確かめる（直されていたら終了コード1）。netplay-kit より古ければ知らせる
 *
 *   node scripts/sync.mjs check --all
 *     games/ の下で netplay-kit.lock.json を持つゲームを、すべて確かめる（手で直されたものが1つでもあれば終了コード1）
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkAllGames, findModified, hashContent as hash, readLock as readLockFile } from '../../../scripts/create-sync.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// web-games の games/（packages/netplay-kit から2つ上）
const GAMES_ROOT = path.resolve(KIT_ROOT, '../../games');
export const LOCK_FILE = 'netplay-kit.lock.json';
const CLIENT_FILES = ['netplay-client.js', 'netplay-client.mjs', 'netplay-lobby.js', 'user-stats.js'];
const LOBBY_FILE = 'netplay-lobby.js';

// ===== 入口 =====

// dirty: netplay-kit にコミットしていない変更があるか（テストで決めるため。省略すると git で確かめる）
export function main(argv, { dirty, gamesRoot = GAMES_ROOT } = {}) {
    const args = parseArgs(argv);
    if (args.command === 'check' && args.all) return checkAll(gamesRoot);
    if (!args.repo) {
        console.error('使い方: node scripts/sync.mjs [check] <ゲームのリポジトリ> [--client-dir 場所] [--client-only] [--force] [--allow-dirty]　／　node scripts/sync.mjs check --all');
        return 2;
    }
    const repo = path.resolve(args.repo);
    if (!fs.existsSync(repo)) {
        console.error(`リポジトリが見つかりません: ${repo}`);
        return 2;
    }
    return args.command === 'check' ? check(repo) : sync(repo, args, dirty ?? kitIsDirty());
}

function parseArgs(argv) {
    const args = { command: 'sync', repo: null, clientDir: null, force: false, statsOnly: false, allowDirty: false, all: false };
    const rest = [...argv];
    if (rest[0] === 'check' || rest[0] === 'sync') args.command = rest.shift();
    while (rest.length > 0) {
        const arg = rest.shift();
        if (arg === '--force') args.force = true;
        else if (arg === '--all') args.all = true;
        else if (arg === '--stats-only') args.statsOnly = true;
        else if (arg === '--allow-dirty') args.allowDirty = true;
        else if (arg === '--client-only') continue;
        else if (arg === '--client-dir') args.clientDir = rest.shift();
        else args.repo = arg;
    }
    return args;
}

// ===== 同期 =====

function sync(repo, args, dirty) {
    if (dirty && !args.allowDirty) {
        console.error('netplay-kit の client に、コミットしていない変更があります。コミットしてから同期してください（作業中のまま配るなら --allow-dirty）');
        return 1;
    }
    const lock = readLock(repo);
    // サーバー側を写していた前の lock は、そのまま同期すると写したサーバー側が消えるので止める
    if (lock?.serverDir && !args.force) {
        console.error(`サーバー側の写し（${lock.serverDir}/）は、なくしました。netplay-kit/server/*.js を import する形に直してから、--force で同期してください（写したサーバー側のファイルは消えます）`);
        return 1;
    }
    const clientDir = args.clientDir ?? lock?.clientDir ?? detectClientDir(repo);
    if (!clientDir) {
        console.error('画面側のフォルダが見つかりません。--client-dir で指定してください（例: js/netplay）');
        return 2;
    }

    // 手で直されたファイルがあれば止める（同期で消えてしまうため）
    if (!args.force) {
        const problems = lock ? findModified(repo, lock) : findUnmanaged(repo, [clientDir]);
        if (problems.length > 0) {
            console.error('コピー先が手で直されています。netplay-kit 側に直しを移してから同期してください（上書きしてよければ --force）:');
            problems.forEach(problem => console.error(`  ${problem}`));
            return 1;
        }
    }

    const { version, commit } = kitVersion();
    const header = `// netplay-kit ${version}（${commit}）からコピーしたファイル。ここでは直さず、netplay-kit で直してから同期する\n`;
    const files = {};
    fs.mkdirSync(path.join(repo, clientDir), { recursive: true });
    const statsOnly = args.statsOnly || Boolean(lock?.statsOnly);
    for (const name of CLIENT_FILES.filter(file => !(statsOnly && file === LOBBY_FILE))) {
        const content = header + fs.readFileSync(path.join(KIT_ROOT, 'client', name), 'utf8');
        const target = path.posix.join(clientDir, name);
        fs.writeFileSync(path.join(repo, target), content);
        files[target] = hash(content);
    }

    // 前の版にあって、今の版にないファイルは消す
    Object.keys(lock?.files ?? {}).filter(file => !(file in files)).forEach(file => {
        fs.rmSync(path.join(repo, file), { force: true });
        console.log(`消しました: ${file}`);
    });

    const nextLock = { version, commit, serverDir: null, clientDir, ...(statsOnly && { statsOnly }), files };
    fs.writeFileSync(path.join(repo, LOCK_FILE), JSON.stringify(nextLock, null, 2) + '\n');
    console.log(`netplay-kit ${version}（${commit}）を ${repo} に同期しました`);
    console.log(`  画面: ${clientDir}/（サーバー側は netplay-kit を import する）`);
    return 0;
}

// dominion・lucky-numbers は public/js、mine-blocks・panel-de-pon は js
function detectClientDir(repo) {
    if (fs.existsSync(path.join(repo, 'public/js'))) return 'public/js/netplay';
    if (fs.existsSync(path.join(repo, 'js'))) return 'js/netplay';
    return null;
}

// ===== 確認 =====

// 写しの問題（手で直された・消された・同期していないファイルがある）の一覧。なければ空（scripts/check-games.mjs から使う）
// 版が古いだけでは問題にしない（check は知らせるだけ）
export function copyProblems(repo) {
    const lock = readLock(repo);
    if (!lock) return [`${LOCK_FILE} がありません`];
    return [...findModified(repo, lock), ...findExtra(repo, lock)];
}

// games/ の下で lock を持つゲームを、すべて確かめる（1つでも手で直されていれば終了コード1）
function checkAll(gamesRoot) {
    return checkAllGames({ gamesRoot, lockFile: LOCK_FILE, label: 'netplay-kit', failedText: '手で直されています', okText: '手で直されたものはありません', checkOne: check });
}

function check(repo) {
    const lock = readLock(repo);
    if (!lock) {
        console.error(`${LOCK_FILE} がありません。先に node scripts/sync.mjs ${repo} で同期してください`);
        return 1;
    }
    const problems = copyProblems(repo);
    const { version, commit } = kitVersion();
    if (problems.length > 0) {
        console.error('コピー先が手で直されています:');
        problems.forEach(problem => console.error(`  ${problem}`));
        return 1;
    }
    console.log(`手で直されたファイルはありません（netplay-kit ${lock.version}（${lock.commit})）`);
    if (lock.commit !== commit || lock.version !== version) {
        console.log(`netplay-kit の今の版は ${version}（${commit}）です。node scripts/sync.mjs ${repo} で更新できます`);
    }
    return 0;
}

// 同期したフォルダに、同期していないファイルが置かれていないか
function findExtra(repo, lock) {
    const full = path.join(repo, lock.clientDir);
    if (!fs.existsSync(full)) return [];
    return fs.readdirSync(full)
        .map(name => path.posix.join(lock.clientDir, name))
        .filter(file => !(file in lock.files))
        .map(file => `同期していないファイル: ${file}`);
}

// 初めて同期する前に、コピー先のフォルダにファイルがあれば止める
function findUnmanaged(repo, dirs) {
    return dirs.flatMap(dir => {
        const full = path.join(repo, dir);
        if (!fs.existsSync(full)) return [];
        return fs.readdirSync(full).map(name => `同期していないファイル: ${path.posix.join(dir, name)}`);
    });
}

// ===== 補助 =====

const readLock = (repo) => readLockFile(repo, LOCK_FILE);

// package.json の版と、git のコミット（配るファイルにコミットしていない変更があれば -dirty を付ける）
function kitVersion() {
    const { version } = JSON.parse(fs.readFileSync(path.join(KIT_ROOT, 'package.json'), 'utf8'));
    let commit = 'unknown';
    try {
        commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: KIT_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        if (kitIsDirty()) commit += '-dirty';
    } catch {
        // git がなくても同期はできる
    }
    return { version, commit };
}

// 配るファイル（client）に、コミットしていない変更があるか（git がなければ false）
function kitIsDirty() {
    try {
        return execFileSync('git', ['status', '--porcelain', '--', 'client'], { cwd: KIT_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() !== '';
    } catch {
        return false;
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
