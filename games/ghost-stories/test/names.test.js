import { describe, expect, it, vi } from 'vitest';

vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));
vi.mock('../public/js/netplay/netplay-lobby.js', () => ({ NetplayLobby: class {}, createServerUrlGetter: async () => () => null }));
vi.mock('../public/js/netplay/user-stats.js', () => ({ currentUser: () => null, recordResult: () => {} }));

const { default: UI } = await import('../public/js/ui.js');

const NAME = '<h1>"a"&';
const ESCAPED = '&lt;h1&gt;&quot;a&quot;&amp;';

// askHelp が開くシートと、選んだあとの案内を覚える
function askHelp(key, players) {
    const sheets = [];
    const picks = [];
    const ui = {
        openSheet: (title, html, buttons) => sheets.push(buttons),
        setPick: (pick) => picks.push(pick),
        send: () => {}
    };
    UI.prototype.askHelp.call(ui, { players, tiles: [{ key }] }, 0);
    return { buttons: sheets[0], picks };
}

const player = (id, alive = true) => ({ id, name: NAME, alive, tile: 0, power: false });

describe('人の名前は、HTML にならない', () => {
    it('風の楼閣：ボタンと、行き先の案内', () => {
        const { buttons, picks } = askHelp('pavilion', [player(0)]);
        expect(buttons[0].label).toBe(ESCAPED);
        buttons[0].run();
        expect(picks[0].text).toBe(`${ESCAPED}の行き先のタイルを選んでください`);
    });

    it('墓所：呼び戻す僧のボタン', () => {
        const { buttons } = askHelp('cemetery', [player(0), player(1, false), player(2, false)]);
        expect(buttons.map(b => b.label)).toEqual([ESCAPED, ESCAPED]);
    });
});
