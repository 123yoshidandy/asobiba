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
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSync } from '../../../scripts/create-sync.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 仕組みは scripts/create-sync.mjs。ここは、この部品の設定だけ
export const { LOCK_FILE, CORE_FILES, main, copyProblems } = createSync({
    kit: 'solo-race-kit',
    kitRoot: KIT_ROOT,
    lockFile: 'solo-race-kit.lock.json',
    coreFiles: ['solo-race.js', 'solo-race-definition.js', 'solo-race-screen.js'],
    defaultDir: 'js/solo-race'
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
