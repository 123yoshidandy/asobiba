// オンライン対戦でまとめて見つかった誤り2種類を、画面の js を読んで調べる
// 1. オンラインの再戦は同じ進行役で onStart が来るので、始める関数が窓を閉じないと、前の結果の窓が残る
// 2. ローカルの進行役（game-controller.js）にしかない関数を、オンラインでも呼ぶと止まる
// どちらも、下の表にない当たりがあれば失敗（終了コード1）
// 使い方: node scripts/online-check.mjs [ゲーム名…]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closesOnStart, hasGameDialog, memberNames, addedMembers, hidesHintOnline, unguardedCalls } from './online-check-rules.mjs';
import { listGames, publicDirOf } from './lib/games.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const gamesDir = join(root, 'games');

// 読んで問題ないと確かめたもの。ゲーム名と理由
export const REMATCH_OK = {
    quacks: '結果は下の窓（#sheet）に出し、beginGame が閉じる'
};
// 「ゲーム名 関数名」と理由
export const CALL_OK = {
    'dou-shou-qi rematchSetup': 'playAgain は「もう一度」からだけ呼び、オンラインは先に online.rematch() へ分かれる',
    'high-low rematchSetup': 'playAgain は「もう一度」からだけ呼び、オンラインは先に online.rematch() へ分かれる',
    'ultimate-tic-tac-toe rematchSetup': 'playAgain は「もう一度」からだけ呼び、オンラインは先に online.rematch() へ分かれる',
    'thirty-one skipToEnd': 'すぐ前の canSkip() が、オンラインなら false を返す'
};

const SKIP_DIRS = /^(netplay|sound|motion)$/;
const jsFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return SKIP_DIRS.test(entry.name) ? [] : jsFiles(join(dir, entry.name));
    return /\.m?js$/.test(entry.name) ? [join(dir, entry.name)] : [];
});

function checkGame(game) {
    const publicDir = publicDirOf(gamesDir, game);
    const lobby = join(publicDir, 'js', 'netplay', 'netplay-lobby.js');
    if (!existsSync(lobby)) return { rematch: false, calls: [] };
    const files = jsFiles(join(publicDir, 'js')).map((file) => ({ file, source: readFileSync(file, 'utf8') }));
    const html = join(publicDir, 'index.html');
    const usesDialog = hasGameDialog(existsSync(html) ? readFileSync(html, 'utf8') : '',
        files.filter(({ file }) => !/\/pwa[\w-]*\.m?js$/.test(file)).map((f) => f.source));
    const rematch = usesDialog && closesOnStart(files.map((f) => f.source)) === false;

    const local = files.filter(({ file }) => file.endsWith('game-controller.js'));
    const online = memberNames(readFileSync(lobby, 'utf8'), /^Online\w*(Controller|Game)$/);
    if (local.length === 0 || online.size === 0) return { rematch, calls: [] };
    files.filter(({ file }) => !file.endsWith('game-controller.js'))
        .forEach(({ source }) => addedMembers(source).forEach((name) => online.add(name)));
    const localOnly = new Set(local.flatMap(({ source }) => [...memberNames(source, /./)]).filter((name) => !online.has(name)));
    if (hidesHintOnline(files.map((f) => f.source))) localOnly.delete('suggest');
    const calls = files.filter(({ file }) => !file.endsWith('game-controller.js'))
        .flatMap(({ file, source }) => unguardedCalls(source, localOnly).map((call) => ({ ...call, file: relative(root, file) })));
    return { rematch, calls };
}

function main() {
    const all = listGames(gamesDir);
    const names = process.argv.slice(2);
    const unknown = names.filter((name) => !all.includes(name));
    if (unknown.length > 0) throw new Error(`ゲームがありません: ${unknown.join(' ')}`);
    const games = names.length > 0 ? names : all;
    const results = games.map((game) => ({ game, ...checkGame(game) }));
    const rematch = results.filter((r) => r.rematch && !REMATCH_OK[r.game]).map((r) => r.game);
    const calls = results.flatMap((r) => r.calls.filter((c) => !CALL_OK[`${r.game} ${c.name}`]));
    if (rematch.length > 0) console.error(`失敗：onStart から始める関数が、同じ進行役の再戦で窓を閉じていない可能性（${rematch.length} 本）\n  ${rematch.join(' ')}`);
    if (calls.length > 0) console.error(`失敗：ローカルの進行役にしかない関数を、守りなしで呼んでいる（${calls.length} 行）\n${calls.map((c) => `  ${c.file}:${c.line} ${c.name} ｜ ${c.text}`).join('\n')}`);
    if (rematch.length > 0 || calls.length > 0) process.exitCode = 1;
    else console.log(`オンライン対戦の誤りは見つかりません（${games.length} 本）`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    try {
        main();
    } catch (error) {
        console.error(error.message);
        process.exitCode = 2;
    }
}
