import { describe, it, expect } from 'vitest';
import { problems } from '../scripts/sync-events.mjs';

// 種目の写し（public/js/puzzles/<id>/）は、元のゲーム（games/<id>）と同じで、手で直されていない
// 食い違うときは `node scripts/sync-events.mjs` で同期し直す（元のゲームを直したあとは、同期が要る）
describe('種目の写し', () => {
    it('元のゲームの今と同じで、手で直されていない', () => {
        expect(problems()).toEqual([]);
    });
});
