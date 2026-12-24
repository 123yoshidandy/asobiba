#!/usr/bin/env node
/**
 * 画面の流れの土台（src/ の下の1つ）を、各ゲームの public/js/shell.js にコピーする（コピーして同期）
 *
 *   node scripts/sync.mjs <ゲーム> [--dir public/js] [--force]
 *     <ゲーム> は games/ の下のフォルダ名か、ゲームのフォルダのパス。shell-kit.lock.json をゲームの直下に置く
 *     コピー先が手で直されていたら、上書きせずに止める（--force で上書きする）
 *
 *   node scripts/sync.mjs check <ゲーム>   手で直されていないか、本体と同じか（違えば終了コード1）
 *   node scripts/sync.mjs check --all      shell-kit.lock.json を持つゲームを、すべて確かめる
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVariantSync } from '../../../scripts/create-sync.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const KINDS = ['loop', 'drag', 'table'];

// どの土台を写すかは、ゲームの package.json の "shellKit"（なければ loop）
export const { LOCK_FILE, main, copyProblems } = createVariantSync({
    kit: 'shell-kit',
    kitRoot: KIT_ROOT,
    lockFile: 'shell-kit.lock.json',
    defaultDir: 'js',
    packageKey: 'shellKit',
    fallback: 'loop',
    filesOf: (kind, kitRoot, headerOf) => {
        if (!KINDS.includes(kind)) throw new Error(`package.json の shellKit は ${KINDS.join('・')} のどれか: ${kind}`);
        return { 'shell.js': headerOf(`${kind}.js`) + fs.readFileSync(path.join(kitRoot, 'src', `${kind}.js`), 'utf8') };
    }
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
