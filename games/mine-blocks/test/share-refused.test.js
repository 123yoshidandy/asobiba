import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';

// <script> で読むファイルから、共有の関数だけを取り出す
const pick = (file, name, params) => new Function(...params, `${readFileSync(new URL(`../public/js/${file}`, import.meta.url), 'utf8')}
return ${name};`);
const refused = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
const window = { matchMedia: () => ({ matches: true }), addEventListener() {} };

describe('共有シートが使えなかったとき', () => {
    it('ゲームの共有は、コピーに替える', async () => {
        const writeText = vi.fn(() => Promise.resolve());
        const label = {};
        const button = { querySelector: () => label, classList: { add() {}, remove() {} } };
        const share = pick('ui.js', 'shareGame', ['window', 'navigator', 'location', 'elements', 'setTimeout'])(
            window, { share: refused, clipboard: { writeText } }, { origin: 'https://example.test', pathname: '/g/' }, { shareButton: button }, () => 0);
        await share();
        expect(writeText).toHaveBeenCalledWith('https://example.test/g/');
    });

    it('招待の共有は、コピーに替える', async () => {
        const writeText = vi.fn(() => Promise.resolve());
        class Client { inviteUrl() { return 'https://example.test/?room=1234'; } }
        const share = pick('online.js', 'shareOnlineInvite', ['NetplayClient', 'getServerUrl', 'window', 'navigator', 'elements', 'setTimeout'])(
            Client, () => '', window, { share: refused, clipboard: { writeText } }, { toast: {} }, () => 0);
        await share();
        expect(writeText).toHaveBeenCalledWith('https://example.test/?room=1234');
    });
});
