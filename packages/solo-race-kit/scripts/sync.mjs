#!/usr/bin/env node
/**
 * 「同じ配牌で競う」オンラインの部品（src/ の下）を、各ゲームの public/js/solo-race/ にコピーする（コピーして同期）
 *
 *   node scripts/sync.mjs <ゲーム> [--force]
 *     <ゲーム> は games/ の下のフォルダ名か、ゲームのフォルダのパス。solo-race-kit.lock.json をゲームの直下に置く
 *     コピー先が手で直されていたら、上書きせずに止める（--force で上書きする）
 *
 *   node scripts/sync.mjs check <ゲーム>   手で直されていないか、本体と同じか（違えば終了コード1）
 *   node scripts/sync.mjs check --all      solo-race-kit.lock.json を持つゲームを、すべて確かめる
 *
 * src/race-log.js（時間つきの操作の記録）は、public/js/race-log.js を持つゲームにだけ配る（solo-race-log.lock.json）。
 * 使い始めるゲームは、空のファイルを置いてから同期する。中身の違う独自の race-log.js は、配らず、上書きもしない
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAllGames, createSync, readLock, resolveGame } from '../../../scripts/create-sync.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 仕組みは scripts/create-sync.mjs。ここは、この部品の設定だけ
const core = createSync({
    kit: 'solo-race-kit',
    kitRoot: KIT_ROOT,
    lockFile: 'solo-race-kit.lock.json',
    coreFiles: ['solo-race.js', 'solo-race-definition.js', 'solo-race-screen.js'],
    defaultDir: 'js/solo-race'
});

export const { LOCK_FILE, CORE_FILES } = core;

// public/js/ の直下に置く記録の部品。場所が solo-race/ と違うので、lock を分ける
export const LOG_LOCK_FILE = 'solo-race-log.lock.json';
const raceLog = createSync({ kit: 'solo-race-kit', kitRoot: KIT_ROOT, lockFile: LOG_LOCK_FILE, coreFiles: ['race-log.js'], defaultDir: 'js' });

// このゲームに race-log.js を配るか（lock がある・空・写しの印がある・本体と同じ中身）
const usesRaceLog = (repo, kitRoot) => {
    if (readLock(repo, LOG_LOCK_FILE)) return true;
    const file = path.join(repo, 'public/js/race-log.js');
    if (!fs.existsSync(file)) return false;
    const text = fs.readFileSync(file, 'utf8');
    return text === '' || text.startsWith('// packages/solo-race-kit ') || text === fs.readFileSync(path.join(kitRoot, 'src/race-log.js'), 'utf8');
};

export const copyProblems = (repo, kitRoot = KIT_ROOT) => [
    ...core.copyProblems(repo, kitRoot),
    ...(usesRaceLog(repo, kitRoot) ? raceLog.copyProblems(repo, kitRoot) : [])
];

export function main(argv, { kitRoot = KIT_ROOT, gamesRoot = path.resolve(kitRoot, '../../games') } = {}) {
    const checking = argv[0] === 'check';
    if (checking && argv.includes('--all')) {
        return checkAllGames({ gamesRoot, lockFile: LOCK_FILE, label: 'packages/solo-race-kit', failedText: '本体と違います', okText: 'すべて本体と同じです', checkOne: (repo) => main(['check', repo], { kitRoot, gamesRoot }) });
    }
    const code = core.main(argv, { kitRoot, gamesRoot });
    const target = argv.find((arg) => !['check', 'sync'].includes(arg) && !arg.startsWith('--'));
    const repo = target ? resolveGame(target, gamesRoot) : null;
    if (code === 2 || !repo || !usesRaceLog(repo, kitRoot)) return code;
    // はじめての同期：中身はもう本体と同じか空なので、置き換えてよい
    const adopt = !checking && !readLock(repo, LOG_LOCK_FILE) && !argv.includes('--force');
    return Math.max(code, raceLog.main(adopt ? [...argv, '--force'] : argv, { kitRoot, gamesRoot }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
