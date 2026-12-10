#!/usr/bin/env node
/**
 * 再生エンジン（src/engine.js・src/engine.mjs）と共通の効果音（src/effects.js）を、各ゲームにコピーする（コピーして同期）
 *
 *   node scripts/sync.mjs <ゲーム> [--dir public/js/sound] [--force]
 *     <ゲーム> は web-games の games/ の下のフォルダ名（abalone なら games/abalone）か、ゲームのフォルダのパス
 *     本体を決まったフォルダにコピーし、sound.lock.json（版・場所・各ファイルの sha256）をゲームの直下に置く
 *     コピー先が手で直されていたら、上書きせずに止める（--force で上書きする）
 *     ゲームの曲（同じフォルダの bgm.js）はゲームが持つ元のファイルなので、コピーも確認もしない
 *
 *   node scripts/sync.mjs check <ゲーム>
 *     コピー先が手で直されていないか、packages/sound の今の本体と同じかを確かめる（違えば終了コード1）
 *
 *   node scripts/sync.mjs check --all
 *     games/ の下で sound.lock.json を持つゲームを、すべて確かめる
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSync } from '../../../scripts/create-sync.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 仕組みは scripts/create-sync.mjs。ここは、この部品の設定だけ
export const { LOCK_FILE, CORE_FILES, main, copyProblems } = createSync({
    kit: 'sound',
    kitRoot: KIT_ROOT,
    lockFile: 'sound.lock.json',
    coreFiles: ['engine.js', 'engine.mjs', 'effects.js'],
    defaultDir: 'js/sound'
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
