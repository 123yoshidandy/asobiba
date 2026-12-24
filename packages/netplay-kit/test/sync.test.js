import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../scripts/sync.mjs';

// netplay-kit を直している途中でもテストが通るように、ふだんは変更なしとして同期する
const run = (argv, options = { dirty: false }) => main(argv, options);

describe('同期の仕組み', () => {
    let repo;

    beforeEach(() => {
        repo = fs.mkdtempSync(path.join(os.tmpdir(), 'netplay-sync-'));
        fs.mkdirSync(path.join(repo, 'js'));
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
        fs.rmSync(repo, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    const lock = () => JSON.parse(fs.readFileSync(path.join(repo, 'netplay-kit.lock.json'), 'utf8'));

    it('画面側だけを決まったフォルダにコピーし、版と各ファイルのハッシュを書く（serverDir は null）', () => {
        expect(run([repo])).toBe(0);
        expect(fs.existsSync(path.join(repo, 'server'))).toBe(false);
        const { version, serverDir, clientDir, files } = lock();
        expect(version).toMatch(/^\d+\.\d+\.\d+$/);
        expect([serverDir, clientDir]).toEqual([null, 'js/netplay']);
        expect(Object.keys(files)).toEqual(['js/netplay/netplay-client.js', 'js/netplay/netplay-client.mjs', 'js/netplay/netplay-lobby.js', 'js/netplay/user-stats.js']);
        expect(fs.readFileSync(path.join(repo, 'js/netplay/netplay-lobby.js'), 'utf8')).toMatch(/^\/\/ netplay-kit .*からコピーしたファイル/);
        expect(run(['check', repo])).toBe(0);
    });

    it('--client-only を付けても同じ', () => {
        expect(run([repo, '--client-only'])).toBe(0);
        expect(Object.keys(lock().files)).toHaveLength(4);
        expect(run([repo])).toBe(0);
        expect(run(['check', repo])).toBe(0);
    });

    it('--stats-only はロビーを写さず、次の同期も同じ', () => {
        expect(run([repo, '--stats-only'])).toBe(0);
        const files = ['js/netplay/netplay-client.js', 'js/netplay/netplay-client.mjs', 'js/netplay/user-stats.js'];
        expect(Object.keys(lock().files)).toEqual(files);
        expect(run([repo])).toBe(0);
        expect(Object.keys(lock().files)).toEqual(files);
        expect(run(['check', repo])).toBe(0);
    });

    it('netplay-kit にコミットしていない変更があれば止め、--allow-dirty なら同期する', () => {
        expect(run([repo], { dirty: true })).toBe(1);
        expect(fs.existsSync(path.join(repo, 'netplay-kit.lock.json'))).toBe(false);
        expect(run([repo, '--allow-dirty'], { dirty: true })).toBe(0);
        expect(run(['check', repo], { dirty: true })).toBe(0);
    });

    it('public/js があれば、画面側はそこにコピーする', () => {
        fs.mkdirSync(path.join(repo, 'public/js'), { recursive: true });
        run([repo]);
        expect(lock().clientDir).toBe('public/js/netplay');
    });

    it('手で直されたら check が失敗し、同期は止まる（--force で上書きできる）', () => {
        run([repo]);
        const file = path.join(repo, 'js/netplay/netplay-lobby.js');
        fs.appendFileSync(file, '// 手で直した\n');
        expect(run(['check', repo])).toBe(1);
        expect(run([repo])).toBe(1);
        expect(fs.readFileSync(file, 'utf8')).toContain('手で直した');
        expect(run([repo, '--force'])).toBe(0);
        expect(run(['check', repo])).toBe(0);
    });

    it('消したファイルや、同期していないファイルも check で見つける', () => {
        run([repo]);
        fs.rmSync(path.join(repo, 'js/netplay/netplay-client.mjs'));
        fs.writeFileSync(path.join(repo, 'js/netplay/extra.js'), '');
        expect(run(['check', repo])).toBe(1);
        const messages = console.error.mock.calls.flat().join('\n');
        expect(messages).toContain('見つかりません: js/netplay/netplay-client.mjs');
        expect(messages).toContain('同期していないファイル: js/netplay/extra.js');
    });

    it('初めての同期で、コピー先にファイルがあれば止める', () => {
        fs.mkdirSync(path.join(repo, 'js/netplay'), { recursive: true });
        fs.writeFileSync(path.join(repo, 'js/netplay/netplay-client.js'), '// 前からあるファイル');
        expect(run([repo])).toBe(1);
    });

    it('サーバー側を写していた前の lock は、写したファイルを消さないように止める', () => {
        run([repo]);
        fs.writeFileSync(path.join(repo, 'netplay-kit.lock.json'), JSON.stringify({ ...lock(), serverDir: 'server/netplay' }));
        expect(run([repo])).toBe(1);
        expect(run([repo, '--force'])).toBe(0);
        expect(lock().serverDir).toBeNull();
    });
});
