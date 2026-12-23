import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome } from '../tools/chrome.mjs';

const fakeChrome = fileURLToPath(new URL('./fixtures/fake-chrome.mjs', import.meta.url));
const version = async (port) => (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const isAlive = (pid) => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};

describe('launchChrome の片付け', () => {
    let tmp;
    let originalTmp;

    beforeEach(() => {
        originalTmp = process.env.TMPDIR;
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'netplay-chrome-test-'));
        process.env.TMPDIR = tmp; // プロフィールをここに作らせて、残りを数える
        fs.chmodSync(fakeChrome, 0o755);
    });
    afterEach(() => {
        // TMPDIR がもともとない環境（Linux の CI）で undefined を代入すると、文字列の 'undefined' が入ってしまう
        if (originalTmp === undefined) delete process.env.TMPDIR;
        else process.env.TMPDIR = originalTmp;
        delete process.env.FAKE_CHROME_IGNORE_TERM;
        vi.restoreAllMocks();
        fs.rmSync(tmp, { recursive: true, force: true });
    });

    it('close は Chrome の終了を待ち、ユーザーデータのディレクトリを消す', async () => {
        const chrome = await launchChrome({ port: 9364, chromePath: fakeChrome });
        const { pid, userDataDir } = await version(9364);
        expect(fs.existsSync(userDataDir)).toBe(true);
        await chrome.close();
        expect(isAlive(pid)).toBe(false);
        expect(fs.readdirSync(tmp)).toEqual([]);
    });

    it('port: 0 なら、Chrome が選んだポートにつなぐ', async () => {
        const chrome = await launchChrome({ port: 0, chromePath: fakeChrome });
        await chrome.close();
        expect(fs.readdirSync(tmp)).toEqual([]);
    });

    it('SIGTERM で止まらない Chrome は、killTimeout のあとに SIGKILL で止める', async () => {
        process.env.FAKE_CHROME_IGNORE_TERM = '1';
        const chrome = await launchChrome({ port: 9365, chromePath: fakeChrome, killTimeout: 300 });
        const { pid } = await version(9365);
        await chrome.close();
        expect(isAlive(pid)).toBe(false);
        expect(fs.readdirSync(tmp)).toEqual([]);
    });

    it('ユーザーデータのディレクトリを消せなくても、close は投げずに警告だけ出す', async () => {
        const chrome = await launchChrome({ port: 9368, chromePath: fakeChrome });
        const { pid } = await version(9368);
        const rmSync = vi.spyOn(fs, 'rmSync').mockImplementation(() => {
            throw Object.assign(new Error('directory not empty'), { code: 'ENOTEMPTY' });
        });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        await expect(chrome.close()).resolves.toBeUndefined();
        expect(rmSync).toHaveBeenCalledWith(expect.stringContaining('netplay-chrome-'), expect.objectContaining({ maxRetries: expect.any(Number) }));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('ENOTEMPTY'));
        expect(isAlive(pid)).toBe(false);
    });

    it('ポートが使われていれば、その Chrome につながずにエラーにする', async () => {
        const first = await launchChrome({ port: 9366, chromePath: fakeChrome });
        const { pid } = await version(9366);
        try {
            await expect(launchChrome({ port: 9366, chromePath: fakeChrome })).rejects.toThrow('すでに使われています');
            expect(isAlive(pid)).toBe(true);
        } finally {
            await first.close();
        }
        expect(fs.readdirSync(tmp)).toEqual([]);
    });

    it('Chrome がすぐ落ちたら、待ちきらずにエラーにし、ユーザーデータのディレクトリを消す', async () => {
        const start = Date.now();
        await expect(launchChrome({ port: 9367, chromePath: '/usr/bin/false' })).rejects.toThrow('起動しませんでした');
        expect(Date.now() - start).toBeLessThan(5000);
        expect(fs.readdirSync(tmp)).toEqual([]);
    });
});

describe('connectChrome の要求の上限（A-15）', () => {
    it('Chrome が落ちてソケットが閉じたら、待っている要求をすべて reject する', async () => {
        const { WebSocketServer } = await import('ws');
        const { connectChrome } = await import('../tools/chrome.mjs');
        const server = new WebSocketServer({ port: 0 });
        await new Promise(resolve => server.on('listening', resolve));
        const sockets = [];
        server.on('connection', socket => sockets.push(socket)); // 返事は返さない
        const chrome = await connectChrome(`ws://127.0.0.1:${server.address().port}`);
        const request = chrome.cdp('Browser.getVersion');
        const assertion = expect(request).rejects.toThrow('閉じました');
        await vi.waitFor(() => expect(sockets).toHaveLength(1));
        sockets[0].terminate(); // Chrome が落ちた
        await assertion;
        server.close();
    });

    it('返事が来ない要求は、時間の上限で reject する', async () => {
        const { WebSocketServer } = await import('ws');
        const { connectChrome } = await import('../tools/chrome.mjs');
        const server = new WebSocketServer({ port: 0 });
        await new Promise(resolve => server.on('listening', resolve));
        const chrome = await connectChrome(`ws://127.0.0.1:${server.address().port}`);
        await expect(chrome.cdp('Browser.getVersion', {}, undefined, 50)).rejects.toThrow('返事がありません');
        await chrome.close();
        server.close();
    });
});
