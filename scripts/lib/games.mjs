// games/ の下のゲームの一覧と、決まった置き場所の読み方（scripts の道具と workflow がここを使う）
// 使い方（workflow 用）: node scripts/lib/games.mjs --list   … ゲームを games/<名前> の形で1行ずつ出す
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// games/ の下のゲーム（package.json のあるフォルダ）の一覧。名前順
export const listGames = (gamesDir) => readdirSync(gamesDir).filter((name) => existsSync(join(gamesDir, name, 'package.json'))).sort();

// 公開するフォルダ（どのゲームも public/ を持つ。check-games.mjs が確かめる）
export const publicDirOf = (gamesDir, game) => join(gamesDir, game, 'public');

// オンライン対戦のサーバーの定義のファイルと、それがあるゲームの一覧。名前順
export const definitionFile = (gamesDir, game) => join(gamesDir, game, 'server', 'src', 'game-definition.js');
export const listOnlineGames = (gamesDir) => listGames(gamesDir).filter((game) => existsSync(definitionFile(gamesDir, game)));

export const readPackage = (gamesDir, game) => JSON.parse(readFileSync(join(gamesDir, game, 'package.json'), 'utf8'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    if (process.argv[2] !== '--list') {
        console.error('使い方: node scripts/lib/games.mjs --list');
        process.exit(2);
    }
    const gamesDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'games');
    console.log(listGames(gamesDir).map((game) => `games/${game}`).join('\n'));
}
