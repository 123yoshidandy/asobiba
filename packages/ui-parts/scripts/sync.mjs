#!/usr/bin/env node
/**
 * 画面の小さな部品（src/ の more-settings.js・round-recap.js・turning-points.js）を、各ゲームにコピーする（コピーして同期）
 *
 * ゲームごとに持つ部品が違うので、public/js に**もうあるファイルだけ**をコピーする（ない所には増やさない）。
 * 何をコピーしたかは lock（ui-parts.lock.json）に残る。部品を新しく使うゲームは、空のファイルを置いてから --force で同期する
 *
 *   node scripts/sync.mjs <ゲーム> [--force]
 *     コピー先が手で直されていたら、上書きせずに止める（--force で上書きする。初めての同期で、もうファイルがあるときも --force が要る）
 *
 *   node scripts/sync.mjs check <ゲーム>
 *     コピー先が手で直されていないか、packages/ui-parts の今の本体と同じかを確かめる（違えば終了コード1）
 *
 *   node scripts/sync.mjs check --all
 *     games/ の下で ui-parts.lock.json を持つゲームを、すべて確かめる
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAllGames, createSync, readLock, resolveGame } from '../../../scripts/create-sync.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const LOCK_FILE = 'ui-parts.lock.json';
export const CORE_FILES = ['more-settings.js', 'round-recap.js', 'turning-points.js'];

// そのゲームがもう持っている部品
const filesOf = (repo) => {
    const dir = readLock(repo, LOCK_FILE)?.dir ?? 'public/js';
    return CORE_FILES.filter((name) => fs.existsSync(path.join(repo, dir, name)));
};

// 仕組みは scripts/create-sync.mjs。コピーするファイルがゲームで違うので、ゲームごとに組み立てる
const syncOf = (coreFiles) => createSync({ kit: 'ui-parts', kitRoot: KIT_ROOT, lockFile: LOCK_FILE, coreFiles, defaultDir: 'js' });

export const copyProblems = (repo, kitRoot = KIT_ROOT) => syncOf(filesOf(repo)).copyProblems(repo, kitRoot);

export function main(argv, { kitRoot = KIT_ROOT, gamesRoot = path.resolve(kitRoot, '../../games') } = {}) {
    const checking = argv[0] === 'check';
    if (checking && argv.includes('--all')) {
        return checkAllGames({ gamesRoot, lockFile: LOCK_FILE, label: 'packages/ui-parts', failedText: '本体と違います', okText: 'すべて本体と同じです', checkOne: (repo) => main(['check', repo], { kitRoot, gamesRoot }) });
    }
    const target = argv.find((arg) => !['check', 'sync'].includes(arg) && !arg.startsWith('--'));
    const repo = target ? resolveGame(target, gamesRoot) : null;
    const files = repo ? filesOf(repo) : [];
    // 配る部品が1つもないゲームには、空の lock を作らない
    if (!checking && repo && fs.existsSync(repo) && files.length === 0) {
        console.error(`配る部品がありません（${CORE_FILES.join('・')} のどれも持っていない）: ${repo}`);
        return 2;
    }
    return syncOf(files).main(argv, { kitRoot, gamesRoot });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
