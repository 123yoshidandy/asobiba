// ゲームのフォルダを走査して、判定に使うファイルの中身をまとめる（context）と、package.json の宣言を読む
import { readdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { gameMetadata } from '../portal/metadata.mjs';
import { ITEMS } from './rules.mjs';
import { listFiles, readText, readJson, readServiceWorker } from './files.mjs';

// packages/pwa の写し。ゲームのコードの判定には含めない（ゲームが呼んでいるかは registerServiceWorker( などで見る）
const PWA_COPIES = /\/js\/(pwa\.m?js|sw-core\.js)$/;
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

// ロジックのファイル（画面・起動・絵・演出・保存・CPU 以外）。名前で決めるので、外れることがある
const NOT_LOGIC = /(ui|main|art|motion|view|screen|render|dom|sound|online|controller|storage|anim|effect|cpu|deck-store|shared-deck)/i;

// 1本のゲームの、判定に使うファイルの中身をまとめて読む
export const gameContext = (gamesDir, game) => {
    const dir = join(gamesDir, game);
    const pub = existsSync(join(dir, 'public')) ? join(dir, 'public') : dir;
    const jsFiles = listFiles(join(pub, 'js'), /\.m?js$/);
    // js/sound/ は共通の音のエンジンの写しと曲のデータ。ゲームのコードの判定には含めない
    const ownJsFiles = jsFiles.filter((file) => !file.includes('/js/sound/') && !PWA_COPIES.test(file));
    const testFiles = ['test', 'tests'].flatMap((name) => listFiles(join(dir, name), /\.m?js$/, new Set(['node_modules'])));
    const pkg = readJson(join(dir, 'package.json')) ?? {};
    const soundDir = join(pub, 'js', 'sound');
    return {
        game,
        dir,
        pub,
        pkg,
        declarations: readDeclarations(pkg),
        jsFiles,
        ownJsFiles,
        js: ownJsFiles.map(readText).join('\n'),
        html: readText(join(pub, 'index.html')),
        css: listFiles(pub, /\.css$/).map(readText).join('\n'),
        manifest: readJson(join(pub, 'manifest.webmanifest')),
        sw: readServiceWorker(pub),
        readme: readText(join(dir, 'README.md')),
        testFiles,
        tests: testFiles.map(readText).join('\n'),
        cpuFiles: ownJsFiles.filter((file) => /^cpu[^/]*\.m?js$/.test(basename(file))),
        logicFiles: ownJsFiles.filter((file) => !NOT_LOGIC.test(basename(file))),
        soundFiles: existsSync(soundDir) ? readdirSync(soundDir).sort() : [],
        meta: gameMetadata(gamesDir, game)
    };
};

const ITEM_IDS = new Set(ITEMS.map((item) => item.id));

// package.json の "standards" を読む。形の誤りは errors に入れる（--check で落とす）
// 例: "standards": { "skip": { "resume": "リアルタイムで、途中で止めない" }, "orientation": "any" }
export const readDeclarations = (pkg) => {
    const declared = pkg?.standards;
    const result = { skip: {}, orientation: null, errors: [] };
    if (declared === undefined) return result;
    if (!isObject(declared)) {
        result.errors.push('package.json の standards は { "skip": { "<項目の id>": "理由" }, "orientation": "any" } の形で書く');
        return result;
    }
    for (const key of Object.keys(declared)) {
        if (!['skip', 'orientation'].includes(key)) result.errors.push(`standards.${key} は決めた欄にない（skip・orientation だけ）`);
    }
    if (declared.skip !== undefined && !isObject(declared.skip)) {
        result.errors.push('standards.skip は { "<項目の id>": "理由" } の形で書く');
    } else {
        for (const [id, reason] of Object.entries(declared.skip ?? {})) {
            if (!ITEM_IDS.has(id)) result.errors.push(`standards.skip の「${id}」は標準の項目にない（docs/standards.md）`);
            else if (typeof reason !== 'string' || !reason.trim()) result.errors.push(`standards.skip の「${id}」に理由がない（理由を文字列で書く）`);
            else result.skip[id] = reason.trim();
        }
    }
    if (declared.orientation !== undefined) {
        if (declared.orientation === 'any') result.orientation = 'any';
        else result.errors.push('standards.orientation に書けるのは "any"（縦横どちらでも遊べる）だけ。縦か横に決めるなら manifest の orientation に書く');
    }
    return result;
};

export const listGames = (gamesDir) => readdirSync(gamesDir)
    .filter((name) => existsSync(join(gamesDir, name, 'package.json')))
    .sort();
