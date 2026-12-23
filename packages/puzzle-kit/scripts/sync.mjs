#!/usr/bin/env node
/**
 * パズルのゲームの共通の画面とロジック（client/ の下）を、各ゲームの public/ にコピーする（コピーして同期）
 *
 *   node scripts/sync.mjs <ゲーム> [--force]
 *     <ゲーム> は web-games の games/ の下のフォルダ名（nonogram なら games/nonogram）か、ゲームのフォルダのパス
 *     client/ の下のファイルを、同じ並びでゲームの public/ にコピーし、puzzle-kit.lock.json（版・場所・各ファイルの sha256）をゲームの直下に置く
 *     コピー先が手で直されていたら、上書きせずに止める（--force で上書きする）
 *     ゲームが持つファイル（js/game.js・js/puzzles/<id>/・js/online-config.js・js/sound/bgm.js・css/theme.css など）は、コピーも確認もしない
 *
 *   node scripts/sync.mjs check <ゲーム>
 *     コピー先が手で直されていないか、packages/puzzle-kit の今の本体と同じかを確かめる（違えば終了コード1）
 *
 *   node scripts/sync.mjs check --all
 *     games/ の下で puzzle-kit.lock.json を持つゲームを、すべて確かめる
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSync } from '../../../scripts/create-sync.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET_DIR = 'public';
// client/ のうち、ほかの部品の本体をそのまま配るファイル（client/ 側は、部品の中で読むための再輸出だけ）
const SHARED = { 'js/random.js': '../random/src/random.js' };
// ゲームが持つはずのファイル（なければ同期のあとで知らせる）
export const GAME_FILES = ['js/game.js', 'js/online-config.js', 'js/sound/bgm.js', 'js/safe-storage.js', 'js/cpu-levels.js', 'css/theme.css'];

// client/ の下のファイルを、同じ並びで写す（ファイルの一覧は、client/ を歩いて決める）
function clientFiles(dir, base = dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return clientFiles(full, base);
        return [path.relative(base, full).split(path.sep).join('/')];
    }).sort();
}

// 仕組みは scripts/create-sync.mjs。ここは、この部品の設定だけ
export const { LOCK_FILE, main, copyProblems } = createSync({
    kit: 'puzzle-kit',
    kitRoot: KIT_ROOT,
    lockFile: 'puzzle-kit.lock.json',
    fixedDir: TARGET_DIR,
    // 先頭の「写しである」の1行は、CSS なら /* */、JS なら //
    files: (kitRoot, headerOf) => {
        const clientDir = path.join(kitRoot, 'client');
        return Object.fromEntries(clientFiles(clientDir).map(file => [file, headerOf(file) + fs.readFileSync(SHARED[file] ? path.join(kitRoot, SHARED[file]) : path.join(clientDir, file), 'utf8')]));
    },
    header: (kit, version, file) => {
        const note = `packages/${kit} ${version} からコピーしたファイル。ここでは直さず、packages/${kit} で直してから同期する`;
        return file.endsWith('.css') ? `/* ${note} */\n` : `// ${note}\n`;
    },
    afterSync: (repo, dir) => {
        const missing = GAME_FILES.filter(file => !fs.existsSync(path.join(repo, dir, file)));
        if (missing.length > 0) console.log(`ゲームが持つファイルがまだありません（README の「ゲームを作る」）: ${missing.join('・')}`);
    }
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
