import { describe, it, expect } from 'vitest';
import { deduce, viewOf, solvesFrom, pickLayout, layoutCandidates } from '../public/js/solver.js';
import { createGame, applyCommand, makeMines, mixSeed, LEVELS, LEVEL_IDS } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

// 見えている状態から、本当に確実なことだけを言っているか（ソルバーは当てずっぽうをしない）
function expectSound(game, result) {
    for (const i of result.safe.keys()) expect(game.mines[i]).toBe(0);
    for (const i of result.mines.keys()) expect(game.mines[i]).toBe(1);
}

describe('ソルバー', () => {
    it.each(LEVEL_IDS)('%s：決めたマスは、本当の盤と合っている（途中の局面でも）', (level) => {
        for (let k = 0; k < 40; k++) {
            const game = createGame({ seed: 1000 + k, level });
            const random = createRandom(k + 1);
            applyCommand(game, { type: 'open', i: Math.floor(random() * game.cols * game.rows) });
            // 決まった安全なマスを開けながら、途中の局面ごとに確かめる
            for (let step = 0; step < 6 && game.status === 'playing'; step++) {
                const result = deduce(viewOf(game));
                expectSound(game, result);
                for (const i of result.safe.keys()) applyCommand(game, { type: 'open', i });
            }
        }
    });

    it('旗や印は見ない（まちがった旗があっても、決めるマスは変わらない）', () => {
        const game = createGame({ seed: 9, level: 'beginner' });
        applyCommand(game, { type: 'open', i: 40 });
        const before = deduce(viewOf(game));
        const closed = game.opened.findIndex(o => !o);
        applyCommand(game, { type: 'mark', i: closed, mark: 1 });
        expect([...deduce(viewOf(game)).safe.keys()]).toEqual([...before.safe.keys()]);
    });

    it('手の理由を返す', () => {
        const game = createGame({ seed: 9, level: 'intermediate' });
        applyCommand(game, { type: 'open', i: 100 });
        const { safe, mines } = deduce(viewOf(game));
        for (const reason of [...safe.values(), ...mines.values()]) expect(['basic', 'subset', 'enum', 'count']).toContain(reason.rule);
    });

    it('論理で解けない盤は、解けないと答える（行き詰まったら止まる）', () => {
        // 上級で、解けない盤が普通にある（約 87%）。止まらずに答えが返る
        let unsolved = 0;
        for (let k = 0; k < 30; k++) {
            if (!solvesFrom('expert', makeMines('expert', k + 1, 200), 200).solved) unsolved++;
        }
        expect(unsolved).toBeGreaterThan(5);
    });
});

describe('運に頼らず解ける盤', () => {
    it.each(LEVEL_IDS)('%s：選んだ盤は、最初の1手から最後まで論理だけで解ける', (level) => {
        const { cols, rows } = LEVELS[level];
        for (let k = 0; k < 5; k++) {
            const start = (k * 41 + 3) % (cols * rows);
            const picked = pickLayout(mixSeed(31, k), level, start, { limit: 400 });
            expect(picked.solved).toBe(true);
            expect(solvesFrom(level, makeMines(level, picked.layout, start), start).solved).toBe(true);
            // 画面の局面からも、決まったマスを開け続けて解ける
            const game = createGame({ seed: 1, level, start, layout: picked.layout });
            for (let guard = 0; guard < 500 && game.status === 'playing'; guard++) {
                const { safe } = deduce(viewOf(game));
                expect(safe.size).toBeGreaterThan(0);
                for (const i of safe.keys()) applyCommand(game, { type: 'open', i });
            }
            expect(game.status).toBe('won');
        }
    });

    it('同じシードと start なら、同じ盤を選ぶ', () => {
        expect(pickLayout(77, 'expert', 100)).toEqual(pickLayout(77, 'expert', 100));
        const first = layoutCandidates(5, 'beginner', 40).next().value;
        expect(first.layout).toBe(5);
        expect(first.index).toBe(0);
    });

    it('探す数で打ち切る。見つからなければ最初の候補を、解けない印つきで返す', () => {
        const picked = pickLayout(5, 'expert', 100, { limit: 1, maxNodes: 1 });
        expect(picked).toMatchObject({ index: 0, layout: 5 });
        const none = pickLayout(5, 'expert', 100, { limit: 1 });
        expect(typeof none.solved).toBe('boolean');
    });
});
