#!/usr/bin/env node
/**
 * CPU の強さの読み替え（src/cpu-levels.js）を、各ゲームにコピーする（コピーして同期。packages/random と同じ作り）
 *
 *   node scripts/sync.mjs <ゲーム> [--dir public/js] [--force]
 *     <ゲーム> は web-games の games/ の下のフォルダ名（chess なら games/chess）か、ゲームのフォルダのパス
 *     本体を決まったフォルダにコピーし、cpu-level.lock.json（版・場所・各ファイルの sha256）をゲームの直下に置く
 *     コピー先が手で直されていたら、上書きせずに止める（--force で上書きする）
 *
 *   node scripts/sync.mjs check <ゲーム>
 *     コピー先が手で直されていないか、packages/cpu-level の今の本体と同じかを確かめる（違えば終了コード1）
 *
 *   node scripts/sync.mjs check --all
 *     games/ の下で cpu-level.lock.json を持つゲームを、すべて確かめる
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSync } from '../../../scripts/create-sync.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 仕組みは scripts/create-sync.mjs。ここは、この部品の設定だけ
export const { LOCK_FILE, CORE_FILES, main, copyProblems } = createSync({
    kit: 'cpu-level',
    kitRoot: KIT_ROOT,
    lockFile: 'cpu-level.lock.json',
    coreFiles: ['cpu-levels.js'],
    defaultDir: 'js'
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
