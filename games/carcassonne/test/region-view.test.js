import { describe, it, expect } from 'vitest';
import { featureAt, regionOverlay, regionSummary, boardFrom } from '../public/js/region-view.js';
import { rotatedTile, TILE_TYPES } from '../public/js/tiles.js';

describe('盤上の要素を調べる', () => {
    it('コマの位置を押すと、どのタイル・向きでもその要素になる', () => {
        TILE_TYPES.forEach(type => [0, 1, 2, 3].forEach(rot => {
            const shape = rotatedTile(type, rot);
            shape.features.forEach((f, i) => expect(featureAt(shape, ...f.spot)).toBe(i));
        }));
    });

    it('つながった領域の点と持ち主を出し、つながり全体を重ね描きする', () => {
        // 開始タイルの道を、西へ 1 枚のばす
        const board = boardFrom([
            { x: 0, y: 0, type: 'D', rot: 0, meeple: null },
            { x: -1, y: 0, type: 'U', rot: 1, meeple: { seat: 1, feature: 0 } }
        ]);
        const region = board.region(0, 0, 1);
        expect(regionSummary(board, region, [{ name: 'A' }, { name: 'B' }])).toBe('道 2枚：今2点・開いた辺1／持ち主 B');
        expect(regionOverlay(region).match(/<line /g)).toHaveLength(4);
    });
});
