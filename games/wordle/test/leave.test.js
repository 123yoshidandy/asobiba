import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('対戦中に部屋を出る確認', () => {
    it('ブラウザの confirm() ではなく、ゲーム内の窓で確かめる', () => {
        const html = read('../public/index.html');
        expect(read('../public/js/online.js')).not.toMatch(/confirm\(/);
        expect(html).toContain('id="online-leave-yes"');
        expect(html).toContain('id="online-leave-no"');
        expect(html).toContain('残った人だけで続きます');
    });
});
