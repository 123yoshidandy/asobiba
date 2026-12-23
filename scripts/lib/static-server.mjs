// 手元の試験（layout-check・online-e2e など）で画面を配る、小さな HTTP サーバー
// ループバックだけで待ち受け、配るフォルダの外は返さない
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, extname, sep } from 'node:path';

export const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
    '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
    '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8'
};

// URL のパス（デコード前）を dir の中のファイルの場所にする。dir の外になるなら null
export function fileIn(dir, pathname) {
    const file = join(dir, decodeURIComponent(pathname));
    return file === dir || file === join(dir, sep) || file.startsWith(join(dir, sep)) ? file : null;
}

// resolve(pathname) は、配るファイル（かフォルダ）の場所を返す。配らないものは null。port が 0 なら OS が空きを選ぶ
export function startStaticServer(resolve, { port = 0 } = {}) {
    const server = http.createServer((request, response) => {
        const notFound = () => response.writeHead(404, { 'Content-Type': MIME['.txt'] }).end('not found');
        const { pathname } = new URL(request.url, 'http://localhost');
        let file;
        try {
            file = resolve(pathname);
        } catch {
            response.writeHead(400).end(); // 不正な % など
            return;
        }
        if (file && existsSync(file) && statSync(file).isDirectory()) {
            if (!pathname.endsWith('/')) {
                response.writeHead(301, { Location: `${pathname}/` }).end();
                return;
            }
            file = join(file, 'index.html');
        }
        if (!file || !existsSync(file)) {
            notFound();
            return;
        }
        response.writeHead(200, { 'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
        createReadStream(file).pipe(response);
    });
    return new Promise((resolveStarted, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => resolveStarted(server));
    });
}
