import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const GAMES = path.join(import.meta.dirname, '../../../games');
// 時計の画面（clock-ui.js）を使うゲーム
const games = fs.readdirSync(GAMES).filter(game => fs.existsSync(path.join(GAMES, game, 'public/js/clock-ui.js')));

describe('持ち時間の説明を遊び方に足せる', () => {
    it.each(games)('%s：遊び方の入れ物に id="help-body" があり、タブに分ける前に足される', (game) => {
        const html = fs.readFileSync(path.join(GAMES, game, 'public/index.html'), 'utf8');
        expect(html).toMatch(/id="help-body"/);
        // clock-ui.js（main.js から読む）が先に足し、そのあとで help-tabs.js がタブに分ける。逆だと、足した分はタブの外に残る
        const main = html.indexOf('js/main.js"');
        const tabs = html.indexOf('js/help-tabs/help-tabs.js"');
        expect(main).toBeGreaterThan(-1);
        if (tabs !== -1) expect(main).toBeLessThan(tabs);
    });
});
