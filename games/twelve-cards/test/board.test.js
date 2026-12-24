import { test, expect } from 'vitest';
import { hintSelection } from '../public/js/board.js';

test('ヒントが「捨てて開く」「取る」のときは、光った札を押すとその通りになる', () => {
    expect(hintSelection({ type: 'drop', slot: 3 })).toEqual({ drop: true });
    expect(hintSelection({ type: 'take', slot: 3 })).toEqual({ take: true });
    expect(hintSelection({ type: 'place', slot: 3 })).toEqual({});
});
