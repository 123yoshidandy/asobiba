#!/usr/bin/env node
/**
 * 盤の並べ物の進行・読み・CPU（src/ の下）を、各ゲームの public/js/ にコピーする（コピーして同期）
 *
 *   node scripts/sync.mjs <ゲーム> [--dir public/js] [--force]
 *     <ゲーム> は games/ の下のフォルダ名か、ゲームのフォルダのパス。line-kit.lock.json をゲームの直下に置く
 *     コピー先が手で直されていたら、上書きせずに止める（--force で上書きする）
 *
 *   node scripts/sync.mjs check <ゲーム>   手で直されていないか、本体と同じか（違えば終了コード1）
 *   node scripts/sync.mjs check --all      line-kit.lock.json を持つゲームを、すべて確かめる
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVariantSync } from '../../../scripts/create-sync.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FILES = ['engine.js', 'game.js', 'cpu-player.js'];

// どれを写すかは、ゲームの package.json の "lineKit"（ファイル名の配列。なければ全部）
export const { LOCK_FILE, main, copyProblems } = createVariantSync({
    kit: 'line-kit',
    kitRoot: KIT_ROOT,
    lockFile: 'line-kit.lock.json',
    defaultDir: 'js',
    packageKey: 'lineKit',
    fallback: FILES,
    filesOf: (names, kitRoot, headerOf) => Object.fromEntries(names.map((name) => {
        if (!FILES.includes(name)) throw new Error(`package.json の lineKit に書けるのは ${FILES.join('・')}: ${name}`);
        return [name, headerOf(name) + fs.readFileSync(path.join(kitRoot, 'src', name), 'utf8')];
    }))
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
