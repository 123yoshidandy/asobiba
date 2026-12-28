import { expect, test } from 'vitest';
import { viewportSize } from '../public/js/layout.js';

test('はみ出した盤で window.innerWidth が広がっていても、文書の側の大きさを使う', () => {
    const doc = { documentElement: { clientWidth: 390, clientHeight: 664 } };
    expect(viewportSize(doc, { innerWidth: 438, innerHeight: 746 })).toEqual({ width: 390, height: 664 });
});

test('文書の大きさが取れないときは、window の大きさを使う', () => {
    const doc = { documentElement: { clientWidth: 0, clientHeight: 0 } };
    expect(viewportSize(doc, { innerWidth: 390, innerHeight: 664 })).toEqual({ width: 390, height: 664 });
});
