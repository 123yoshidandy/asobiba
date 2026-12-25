import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

// 音とロビーは画面（document）がないと用意できないので、置き換える
vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));
vi.mock('../public/js/netplay/netplay-lobby.js', () => ({ NetplayLobby: class {}, createServerUrlGetter: () => () => '' }));

const view = { phase: 'end', accused: null, lastVotes: null, players: [{ id: 0, name: 'a' }], result: { winner: 'major', odd: [0], answer: null, majorWord: 'x', minorWord: 'y' } };
const htmlFor = (you) => Object.assign(Object.create(UI.prototype), { view: { ...view, you }, controller: { isOnline: true } }).stageHtml();

describe('結果の画面', () => {
    it('観戦者には「もう一度」を出さない', () => {
        expect(htmlFor(null)).not.toContain('data-act="again"');
        expect(htmlFor(0)).toContain('data-act="again"');
    });
});
