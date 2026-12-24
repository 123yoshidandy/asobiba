import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const read = (path) => readFileSync(new URL(`../public/${path}`, import.meta.url), 'utf8');

describe('終局後の操作の欄', () => {
    it('「出す」のボタンと、終局用の置き場が別にある', () => {
        const html = read('index.html');
        expect(html).toMatch(/id="play"[^>]*>[^<]*<\/button><span id="end-actions"/);
    });

    it('盤を見たあとも「出す」を消さない（もう一度・続きからで使う）', () => {
        const ui = read('js/ui.js');
        expect(ui).not.toMatch(/\$\('#actions'\)\.(innerHTML|textContent|replaceChildren)/);
    });
});
