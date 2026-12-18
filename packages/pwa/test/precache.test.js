import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main, precacheList, precacheProblems, readPrecache, renderPrecache, updatePrecache } from '../tools/precache.mjs';

let game;

const write = (file, text = '') => {
    fs.mkdirSync(path.dirname(path.join(game, 'public', file)), { recursive: true });
    fs.writeFileSync(path.join(game, 'public', file), text);
};

beforeEach(() => {
    game = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-precache-'));
    for (const file of ['index.html', 'manifest.webmanifest', 'favicon.svg', 'icon-192.png', 'extra.png', 'css/style.css', 'js/main.js', 'js/sw-core.js', 'js/asobiba-logo.svg', 'js/netplay/netplay-client.mjs', 'data/decks.json']) write(file);
    write('sw.js', "const CACHE = 'g-v1';\nconst PRECACHE = [];\nimportScripts('js/sw-core.js');\n");
    vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
    fs.rmSync(game, { recursive: true, force: true });
    vi.restoreAllMocks();
});

describe('precache', () => {
    it('public/ の実際のファイルから一覧を作る（なければ入れない。css・js（一覧に戻るボタンのロゴの SVG を含む）・data の下を歩く）', () => {
        expect(precacheList(path.join(game, 'public'))).toEqual([
            './', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'icon-192.png', 'extra.png',
            'css/style.css', 'js/asobiba-logo.svg', 'js/main.js', 'js/netplay/netplay-client.mjs', 'js/sw-core.js', 'data/decks.json'
        ]);
    });

    it('sw.js の PRECACHE だけを作り直し、CACHE と importScripts はそのまま。2度目は変わらない', () => {
        expect(updatePrecache(game)).toBe(false);
        const sw = fs.readFileSync(path.join(game, 'public/sw.js'), 'utf8');
        expect(sw).toMatch(/^const CACHE = 'g-v1';\nconst PRECACHE = \[\n {4}'\.\/',/);
        expect(sw).toMatch(/\];\nimportScripts\('js\/sw-core\.js'\);\n$/);
        expect(readPrecache(sw)).toEqual(precacheList(path.join(game, 'public')));
        expect(updatePrecache(game)).toBe(true);
    });

    it('--check は書き換えず、食い違えば終了コード1', () => {
        const before = fs.readFileSync(path.join(game, 'public/sw.js'), 'utf8');
        expect(main([game, '--check'])).toBe(1);
        expect(fs.readFileSync(path.join(game, 'public/sw.js'), 'utf8')).toBe(before);
        expect(main([game])).toBe(0);
        expect(main([game, '--check'])).toBe(0);
    });

    it('precacheProblems は、足りないファイルと、public/ にないファイルを知らせる（並びと書き方は見ない）', () => {
        updatePrecache(game);
        expect(precacheProblems(path.join(game, 'public'))).toEqual([]);
        write('js/new.js');
        expect(precacheProblems(path.join(game, 'public')).join('\n')).toContain('足りない：js/new.js');
        fs.rmSync(path.join(game, 'public/js/main.js'));
        expect(precacheProblems(path.join(game, 'public')).join('\n')).toContain('public/ にない：js/main.js');
    });

    it('renderPrecache は 120 桁で折り返す', () => {
        const out = renderPrecache('const PRECACHE = [];', Array.from({ length: 30 }, (_, i) => `js/file-${i}.js`));
        expect(out.split('\n').every(line => line.length <= 120)).toBe(true);
    });
});
