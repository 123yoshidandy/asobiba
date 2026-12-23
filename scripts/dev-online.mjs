// 全ゲームのオンライン対戦を、手元の1つのテスト用サーバーで受け持つ（保存先はメモリ。AWS は使わない）
// 使い方: npm run dev:online   （ポートは PORT で変えられる。既定 8787）
//   画面は ws://localhost:<PORT>?game=<ゲームの名前> につなぐ（各ゲームの online-config.js が、localhost で開いたときにそうする）
//   ゲームの定義（games/<名前>/server/src/game-definition.js）は、そのゲームが最初につながったときに読み込む
//   同じポートの HTTP で、ポケモンいえるかな の共有図鑑の API（/dex。server/src/dex.js。docs/shared-dex.md）も受け持つ
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startMultiDevServer } from 'netplay-kit/server/dev-server.js';
import { createDexHandler, MemoryDexStore } from '../server/src/dex.js';

const gamesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'games');

export const loadDefinition = async (name) => {
    const file = join(gamesDir, name, 'server', 'src', 'game-definition.js');
    if (!existsSync(file)) return null;
    return (await import(pathToFileURL(file).href)).default;
};

// HTTP の要求を、API Gateway の HTTP API（ペイロード 2.0）と同じ形の event にして handler に渡す（node:http の request の受け口）
export const serveHttpApi = (handler) => (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', async () => {
        const result = await handler({
            rawPath: url.pathname,
            queryStringParameters: Object.fromEntries(url.searchParams),
            requestContext: { http: { method: request.method, sourceIp: request.socket.remoteAddress ?? 'local' } },
            body,
            isBase64Encoded: false
        });
        response.writeHead(result.statusCode, result.headers).end(result.body);
    });
};

// /dex で始まる要求だけを共有図鑑の API に回し、ほかは元の受け口（記録の API）に渡す
export function addDexRoutes(web, { store = new MemoryDexStore(), log = () => {} } = {}) {
    const dex = serveHttpApi(createDexHandler({ store, log }));
    const others = web.listeners('request');
    web.removeAllListeners('request');
    web.on('request', (request, response) => {
        if (new URL(request.url ?? '/', 'http://localhost').pathname.startsWith('/dex')) dex(request, response);
        else others.forEach((listener) => listener(request, response));
    });
    return store;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const { web } = startMultiDevServer({ load: loadDefinition });
    addDexRoutes(web, { log: (entry) => console.log(JSON.stringify(entry)) });
    console.log('共有図鑑の API（ポケモンいえるかな）: http://localhost:<PORT>/dex（保存先はメモリ）');
}
