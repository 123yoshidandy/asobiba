#!/usr/bin/env node
/**
 * PWA の service worker の本体（src/sw-core.js）と画面の側の手伝い（src/pwa.js・src/pwa.mjs）・「一覧に戻る」ボタンのロゴ（src/asobiba-logo.svg）を、各ゲームにコピーする（コピーして同期。packages/sound と同じ作り）
 *
 *   node scripts/sync.mjs <ゲーム> [--dir public/js] [--force]
 *     <ゲーム> は web-games の games/ の下のフォルダ名（chess なら games/chess）か、ゲームのフォルダのパス
 *     本体を決まったフォルダにコピーし、pwa.lock.json（版・場所・各ファイルの sha256）をゲームの直下に置く
 *     コピー先が手で直されていたら、上書きせずに止める（--force で上書きする）
 *
 *   node scripts/sync.mjs check <ゲーム>
 *     コピー先が手で直されていないか、packages/pwa の今の本体と同じかを確かめる（違えば終了コード1）
 *
 *   node scripts/sync.mjs check --all
 *     games/ の下で pwa.lock.json を持つゲームを、すべて確かめる
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSync } from '../../../scripts/create-sync.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 仕組みは scripts/create-sync.mjs。ここは、この部品の設定だけ
export const { LOCK_FILE, CORE_FILES, main, copyProblems } = createSync({
    kit: 'pwa',
    kitRoot: KIT_ROOT,
    lockFile: 'pwa.lock.json',
    coreFiles: ['sw-core.js', 'pwa.js', 'pwa.mjs', 'asobiba-logo.svg'],
    defaultDir: 'js',
    // SVG には // のコメントが書けないので、XML のコメントにする
    header: (kit, version, file) => file.endsWith('.svg')
        ? `<!-- packages/${kit} ${version} からコピーしたファイル。ここでは直さず、packages/${kit} で直してから同期する -->\n`
        : `// packages/${kit} ${version} からコピーしたファイル。ここでは直さず、packages/${kit} で直してから同期する\n`
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
