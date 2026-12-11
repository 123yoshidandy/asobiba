#!/usr/bin/env node
/**
 * 種目のパズルを、元のゲームから写す（コピーして同期。ビルドはしない）
 *
 *   node scripts/sync-events.mjs          games/<id>/public/js/puzzles/<id>/ を、このゲームの public/js/puzzles/<id>/ にコピーし、events.lock.json を置く
 *   node scripts/sync-events.mjs check    写しが手で直されていないか・元のゲームの今と同じかを確かめる（違えば終了コード1）
 *
 * 写しは直さない。パズルを直すときは元のゲームを直して、ここで同期する。写しの先頭の1行に、元の場所を書く
 * 種類のフォルダの import（../../random.js・../common/dom.js・../../motion/motion.js）は、このゲームの public/js/ の下にも同じものがあるので、そのまま動く
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { EVENT_IDS } from './events.mjs';

const GAME_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GAMES_DIR = path.resolve(GAME_ROOT, '..');
const LOCK_FILE = path.join(GAME_ROOT, 'events.lock.json');

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const sourceDir = (id) => path.join(GAMES_DIR, id, 'public', 'js', 'puzzles', id);
const targetDir = (id) => path.join(GAME_ROOT, 'public', 'js', 'puzzles', id);
const header = (id) => `// games/${id} からコピーしたファイル。ここでは直さず、games/${id} で直してから同期する\n`;
const listFiles = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(name => name.endsWith('.js')).sort() : []);

// 写しの中身（ファイル名 → 文字列）
export function expectedFiles(id) {
    return Object.fromEntries(listFiles(sourceDir(id)).map(name => [name, header(id) + fs.readFileSync(path.join(sourceDir(id), name), 'utf8')]));
}

export function sync() {
    const lock = {};
    for (const id of EVENT_IDS) {
        const files = expectedFiles(id);
        if (Object.keys(files).length === 0) throw new Error(`games/${id} にパズルの種類がありません`);
        fs.rmSync(targetDir(id), { recursive: true, force: true });
        fs.mkdirSync(targetDir(id), { recursive: true });
        for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(targetDir(id), name), text);
        lock[id] = Object.fromEntries(Object.entries(files).map(([name, text]) => [name, sha(text)]));
    }
    fs.writeFileSync(LOCK_FILE, `${JSON.stringify(lock, null, 2)}\n`);
    return lock;
}

// 食い違いの文の一覧（なければ空）
export function problems() {
    const found = [];
    const lock = fs.existsSync(LOCK_FILE) ? JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8')) : {};
    for (const id of Object.keys(lock)) if (!EVENT_IDS.includes(id)) found.push(`${id}：events.lock.json にあるが、種目の一覧にない`);
    for (const id of EVENT_IDS) {
        if (!lock[id]) { found.push(`${id}：events.lock.json にない（同期していない）`); continue; }
        const copies = listFiles(targetDir(id));
        const wanted = expectedFiles(id);
        if (copies.join() !== Object.keys(lock[id]).join()) found.push(`${id}：写しのファイルが、lock と違う`);
        for (const name of copies) {
            const text = fs.readFileSync(path.join(targetDir(id), name), 'utf8');
            if (sha(text) !== lock[id][name]) found.push(`${id}/${name}：写しが手で直されている`);
            else if (wanted[name] !== text) found.push(`${id}/${name}：games/${id} の今と違う（同期していない）`);
        }
        if (Object.keys(wanted).join() !== copies.join()) found.push(`${id}：games/${id} のファイルの一覧が変わった`);
    }
    return found;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    if (process.argv[2] === 'check') {
        const found = problems();
        found.forEach(line => console.log(line));
        console.log(found.length ? `${found.length} 件の食い違いがあります` : '種目の写しは、元のゲームと同じです');
        process.exitCode = found.length ? 1 : 0;
    } else {
        const lock = sync();
        console.log(`種目 ${Object.keys(lock).length} 種類を同期しました: ${Object.keys(lock).join('・')}`);
    }
}
