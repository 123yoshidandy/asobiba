// まとめたサーバー（server/src/handler.js）を、Lambda に載せる形に束ねる（docs/server-merge.md）
// - --splitting で、ゲームごとに別のファイル（chunk）にする。Lambda は import() したゲームだけを読み込む
// - 入口は server/dist/handler.mjs（template.yaml の Handler: handler.handler）と、
//   利用者ごとの記録の HTTP API の server/dist/stats-handler.mjs（Handler: stats-handler.handler。docs/user-stats.md）、
//   要望・不具合の feedback-handler.mjs（docs/feedback.md）、ポケモンいえるかな の共有図鑑の dex-handler.mjs（docs/shared-dex.md）
// - @aws-sdk/* は Lambda の実行環境にあるので束ねない
// - 束ねた後で、オンライン対戦のあるゲームの定義（game-definition.js）が全部 chunk になったかを確かめ、欠けていれば失敗する
//   （esbuild が import() の形をまとめられないと、実行時に読み込みで失敗し、そのゲームの接続が 400 になるため）
// 使い方: npm run build:server   （node scripts/build-server.mjs [出力先のフォルダ]）
import { build } from 'esbuild';
import { readdirSync, existsSync, rmSync, statSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { listGames, listOnlineGames } from './lib/games.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// server/src/game-definition.js のあるゲーム（オンライン対戦を入れたゲーム。入口は定義を読み込む）
export const onlineGames = () => listOnlineGames(join(root, 'games'));

const DEFAULT_OUTDIR = join(root, 'server', 'dist');

// 出力先は丸ごと消してから作るので、消してよいフォルダ（ない・空・前の出力がある・既定の出力先）かを先に確かめる
export function assertRemovable(outdir) {
    if (resolve(outdir) === DEFAULT_OUTDIR || !existsSync(outdir)) return;
    if (statSync(outdir).isDirectory() && (readdirSync(outdir).length === 0 || existsSync(join(outdir, 'handler.mjs')))) return;
    throw new Error(`出力先 ${outdir} は空でも前の出力（handler.mjs）でもないので、消さずに止めます。別のフォルダを指定してください`);
}

export async function buildServer({ outdir = DEFAULT_OUTDIR } = {}) {
    assertRemovable(outdir);
    rmSync(outdir, { recursive: true, force: true });
    const result = await build({
        absWorkingDir: root,
        entryPoints: ['server/src/handler.js', 'server/src/stats-handler.js', 'server/src/feedback-handler.js', 'server/src/dex-handler.js'],
        bundle: true,
        splitting: true,
        platform: 'node',
        format: 'esm',
        target: 'node22',
        external: ['@aws-sdk/*'],
        outdir,
        outExtension: { '.js': '.mjs' },
        chunkNames: 'chunks/[name]-[hash]',
        // 記録の API（stats-handler.js）が受け付けるゲームの一覧
        define: { __GAME_NAMES__: JSON.stringify(listGames(join(root, 'games'))) },
        metafile: true,
        logLevel: 'warning'
    });

    // ゲームの定義（game-definition.js）を入口に持つ chunk を、ゲームごとに探す
    const chunkOf = new Map();
    for (const [file, output] of Object.entries(result.metafile.outputs)) {
        const match = output.entryPoint?.match(/^games\/([^/]+)\/server\/src\/game-definition\.js$/);
        if (match) chunkOf.set(match[1], relative(outdir, resolve(root, file)));
    }
    const games = onlineGames();
    const missing = games.filter((name) => !chunkOf.has(name));
    return { outdir, games, chunkOf, missing, metafile: result.metafile };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const outdir = process.argv[2] ? resolve(process.argv[2]) : undefined;
    const { outdir: dir, games, chunkOf, missing } = await buildServer({ outdir });
    console.log(`${relative(root, dir) || dir}/handler.mjs・stats-handler.mjs・feedback-handler.mjs・dex-handler.mjs と、ゲームごとの chunk ${chunkOf.size} 個（オンライン対戦のあるゲーム ${games.length} 本）`);
    if (missing.length > 0) {
        console.error(`chunk にならなかったゲーム: ${missing.join(', ')}`);
        process.exit(1);
    }
}
