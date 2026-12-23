import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileIn, startStaticServer } from './static-server.mjs';

// fetch は .. を畳むので、書いたとおりのパスで送る
const get = (port, path) => new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path }, (response) => {
        let body = '';
        response.on('data', (chunk) => { body += chunk; });
        response.on('end', () => resolve({ status: response.statusCode, body, headers: response.headers }));
    }).on('error', reject).end();
});

test('配るフォルダの中だけを返し、外・不正な URL は返さない', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'static-'));
    const dir = join(root, 'public');
    mkdirSync(join(dir, 'sub'), { recursive: true });
    mkdirSync(join(root, 'public-x'));
    writeFileSync(join(dir, 'index.html'), 'top');
    writeFileSync(join(dir, 'sub', 'index.html'), 'sub');
    writeFileSync(join(root, 'public-x', 'secret'), 'secret');
    const server = await startStaticServer((pathname) => fileIn(dir, pathname));
    t.after(() => { server.close(); rmSync(root, { recursive: true, force: true }); });
    const { port } = server.address();

    assert.equal((await get(port, '/')).body, 'top');
    assert.equal((await get(port, '/sub')).headers.location, '/sub/');
    assert.equal((await get(port, '/sub/')).body, 'sub');
    assert.equal((await get(port, '/..%2Fpublic-x/secret')).status, 404);
    assert.equal((await get(port, '/%E0%A4%A')).status, 400);
});
