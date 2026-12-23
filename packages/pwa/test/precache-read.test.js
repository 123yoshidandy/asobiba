import { describe, it, expect } from 'vitest';
import { readPrecache } from '../tools/precache.mjs';

describe('readPrecache', () => {
    it('引用符の種類によらず読み、コメントは読まない', () => {
        const sw = "const PRECACHE = [\n    './', \"index.html\", `js/main.js`, // 'old.js'\n    'css/style.css'\n];\n";
        expect(readPrecache(sw)).toEqual(['./', 'index.html', 'js/main.js', 'css/style.css']);
    });

    it('PRECACHE がなければ null', () => {
        expect(readPrecache('self.x = 1;')).toBeNull();
    });
});
