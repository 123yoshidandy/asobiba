import { describe, it, expect, vi } from 'vitest';
import definition from '../server/src/game-definition.js';

// 画面の代わりの空の部品。id ごとの要素は覚える
const blank = () => new Proxy(function () {}, {
    get: (target, key) => {
        if (key === 'hidden' && Object.hasOwn(target, key)) return target[key];
        if (key === Symbol.toPrimitive) return () => 0;
        if (key === Symbol.iterator) return function* () {};
        if (key === 'then') return undefined;
        if (key === 'open' || key === 'hidden') return false;
        if (key === 'length') return 0;
        if (key === 'name') return '';
        if (!(key in target)) target[key] = blank();
        return target[key];
    },
    set: (target, key, value) => { Object.defineProperty(target, key, { value, writable: true, configurable: true }); return true; },
    apply: () => blank(),
    construct: () => blank()
});
const elements = {};
const element = (id) => (elements[id] ??= blank());
const document = blank();
document.hidden = false;
document.querySelector = (s) => (String(s).includes('[open]') ? null : element(String(s).replace(/^#/, '')));
document.querySelectorAll = () => [];
document.getElementById = element;
for (const [name, value] of Object.entries({ window: blank(), document, navigator: blank(), location: new URL('http://localhost/'), localStorage: blank(), history: blank(),
    matchMedia: () => blank(), MutationObserver: blank(), ResizeObserver: blank(), requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, addEventListener: () => {} })) {
    vi.stubGlobal(name, value);
}
let lobbyOptions;
vi.mock('../public/js/netplay/netplay-lobby.js', async (original) => ({ ...(await original()), NetplayLobby: class { constructor(options) { lobbyOptions = options; return blank(); } } }));
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

await import('../public/js/main.js');

describe('観戦の操作の欄', () => {
    it('観戦者には、「見送る」を出さない', () => {
        const players = [{ name: 'あお', isCPU: true }, { name: 'べに', isCPU: true }];
        const game = definition.create({ players, settings: definition.settings.defaults(), random: () => 0.5 });
        const view = definition.spectatorView(game, { since: 0 });
        lobbyOptions.onStart({ isOnline: true, getView: () => view, send() {}, on() {}, pause() {}, resume() {}, stop() {}, lobby: { spectator: true }, net: blank() });
        expect(element('pass').hidden).toBe(true);
    });
});
