#!/usr/bin/env node
/**
 * sw.js の先に読むファイルの一覧（PRECACHE）を、ゲームの public/ の中のファイルから作り直す（packages/pwa のツール。ゲームには写さない）
 *
 *   node packages/pwa/tools/precache.mjs <ゲームのフォルダ> [--check]
 *     パズルのゲームは package.json の "sw" から `node ../../packages/puzzle-kit/tools/precache.mjs .`（このツールを呼ぶ）で流す（npm run sw）
 *     --check なら書き換えず、食い違えば終了コード1
 *   一覧：ページ・manifest・アイコン（public/ の直下にあるもの）、css/ の下の CSS、js/ の下の JS と SVG（一覧に戻るボタンのロゴ）すべて（netplay-kit・音・pwa の写しを含む）、data/ の下の JSON
 *   ファイルを足したり、部品を同期したりしたら作り直す。scripts/check-games.mjs が、全ゲームの食い違いを見つける
 */

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// public/ の直下のファイルのうち、先に並べる順（なければ入れない）。そのほかの画像（png・svg）は、あとに名前順で足す
const ROOT_FIRST = ['index.html', 'manifest.webmanifest', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];

function filesIn(publicDir, dir, pattern) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return filesIn(publicDir, path, pattern);
        return pattern.test(name) ? [relative(publicDir, path).split('\\').join('/')] : [];
    });
}

export function precacheList(publicDir) {
    const rootFiles = readdirSync(publicDir).filter(name => statSync(join(publicDir, name)).isFile());
    const rootFirst = ROOT_FIRST.filter(name => rootFiles.includes(name));
    const rootImages = rootFiles.filter(name => /\.(png|svg)$/.test(name) && !ROOT_FIRST.includes(name)).sort();
    return [
        './',
        ...rootFirst,
        ...rootImages,
        ...filesIn(publicDir, join(publicDir, 'css'), /\.css$/).sort(),
        ...filesIn(publicDir, join(publicDir, 'js'), /\.(m?js|svg)$/).sort(),
        ...filesIn(publicDir, join(publicDir, 'data'), /\.json$/).sort()
    ];
}

export function renderPrecache(sw, list) {
    const lines = [];
    let line = '   ';
    for (const file of list) {
        const item = ` '${file}',`;
        if (line.length + item.length > 120) {
            lines.push(line);
            line = '   ';
        }
        line += item;
    }
    lines.push(line.replace(/,$/, ''));
    return sw.replace(/const PRECACHE = \[[\s\S]*?\];/, `const PRECACHE = [\n${lines.join('\n')}\n];`);
}

// sw.js の PRECACHE に書いてあるファイル（コメントの行は読まない）。PRECACHE がなければ null
// build-site・standards の判定・test-kit の describePwa も、これで読む
export function readPrecache(sw) {
    const body = sw.match(/const PRECACHE = \[([\s\S]*?)\];/)?.[1];
    if (body === undefined) return null;
    return [...body.replace(/\/\/[^\n]*/g, '').matchAll(/(['"`])((?:(?!\1)[^\n])+)\1/g)].map(match => match[2]);
}

// sw.js の PRECACHE が public/ の実際の構成と合っているか。食い違い（足りない・余計）を文の配列で返す（空なら合っている。並びと書き方は見ない）
export function precacheProblems(publicDir) {
    const file = join(publicDir, 'sw.js');
    if (!existsSync(file)) return [];
    const have = readPrecache(readFileSync(file, 'utf8'));
    if (!have) return ['sw.js に const PRECACHE がない'];
    const want = precacheList(publicDir);
    const problems = [];
    const missing = want.filter(name => !have.includes(name));
    const extra = have.filter(name => !want.includes(name));
    if (missing.length) problems.push(`sw.js の PRECACHE に足りない：${missing.join('、')}`);
    if (extra.length) problems.push(`sw.js の PRECACHE にあるが public/ にない：${extra.join('、')}`);
    return problems;
}

// ゲームのフォルダの sw.js を作り直す（check なら書き換えない）。最新なら true
export function updatePrecache(gameDir, { check = false } = {}) {
    const publicDir = join(gameDir, 'public');
    const file = join(publicDir, 'sw.js');
    const sw = readFileSync(file, 'utf8');
    const next = renderPrecache(sw, precacheList(publicDir));
    if (next === sw) return true;
    if (!check) writeFileSync(file, next);
    return false;
}

export function main(args) {
    const gameDir = resolve(args.find(arg => !arg.startsWith('--')) ?? '.');
    const check = args.includes('--check');
    const fresh = updatePrecache(gameDir, { check });
    if (check) {
        console.log(fresh ? 'sw.js の PRECACHE は最新' : 'sw.js の PRECACHE が古い。npm run sw で作り直す');
        return fresh ? 0 : 1;
    }
    console.log(fresh ? 'sw.js の PRECACHE は最新' : `sw.js の PRECACHE を作り直した（${precacheList(join(gameDir, 'public')).length} 件）`);
    return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
