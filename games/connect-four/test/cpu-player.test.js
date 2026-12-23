import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, think, normalizeLevel, CPU_LEVELS } from '../public/js/cpu-player.js';
import { analyze, bruteForce, WIN } from '../public/js/engine.js';
import { legalColumns } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf } from './helpers.js';

const viewOf = (rows, current, ply = 20) => ({ board: boardOf(rows), current, redSeat: 0, ply, moves: legalColumns(boardOf(rows)) });

describe('強さの名前', () => {
  it('3段階で、旧い id と知らない id は読み替える', () => {
    expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
    expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
    expect(['expert', 'hard', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
    expect([undefined, null, 'practice', 'x'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
  });
});

describe('CPU どうしの試合', () => {
  it('どの強さの組み合わせでも、最後まで止まらずに終わる', () => {
    const pairs = [
      ...Array.from({ length: 6 }, (_, i) => [['easy', 'easy'], i]),
      ...Array.from({ length: 6 }, (_, i) => [['normal', 'normal'], i]),
      [['strong', 'easy'], 1], [['easy', 'strong'], 2], [['strong', 'normal'], 3]
    ];
    pairs.forEach(([levels, seed]) => {
      const { game } = playMatch({ levels, seed });
      expect(game.isOver(), `${levels} ${seed}`).toBe(true);
    });
  });

  it('ふつうはやさしいに、つよいはふつうに勝ち越す', () => {
    const a = runMatches({ games: 20, a: 'normal', b: 'easy' });
    expect(a.stuck).toBe(0);
    expect(a.winsA).toBeGreaterThanOrEqual(16);
    const b = runMatches({ games: 4, a: 'strong', b: 'normal', opening: 2 });
    expect(b.stuck).toBe(0);
    expect(b.winsA).toBeGreaterThan(b.winsB);
  }, 120000);
});

describe('手の選び方', () => {
  it('どの強さも、すぐ勝てる手を選び、すぐ負ける手を避ける（やさしいも、読むときは）', () => {
    // 赤が下段に3つ。右（列3）に落とせば勝ち
    const win = viewOf(['.......', '.......', '.......', '.......', '.......', 'RRR....'], 0);
    ['normal', 'strong'].forEach(level => expect(chooseMove(win, level), level).toBe(3));
    // 黄の番：赤が3つ並んでいるので、列3に落として止める
    const block = viewOf(['.......', '.......', '.......', '.......', 'Y......', 'RRR.Y..'], 1);
    ['normal', 'strong'].forEach(level => expect(chooseMove(block, level), level).toBe(3));
  });

  it('自分の4つ目は、どの強さでも、どの局面の乱数でも必ず置く', () => {
    const rows = ['.......', '.......', '.......', '.......', '.......', 'RRR....'];
    for (let ply = 0; ply < 40; ply++) {
      CPU_LEVELS.forEach(level => expect(chooseMove(viewOf(rows, 0, ply), level), `${level} ${ply}`).toBe(3));
    }
  });

  it('ふつうは、相手の4つ目をたいてい止めるが、ときどき見落とす', () => {
    const rows = ['.......', '.......', '.......', '.......', 'Y......', 'RRR.Y..'];
    const blocked = Array.from({ length: 200 }, (_, ply) => chooseMove(viewOf(rows, 1, ply), 'normal')).filter(col => col === 3).length;
    expect(blocked).toBeGreaterThan(140);
    expect(blocked).toBeLessThan(200);
  });

  it('やさしいは、いつでも合法な列を選ぶ', () => {
    for (let ply = 0; ply < 40; ply++) {
      const game = new Game([{ name: 'a', isCPU: true, cpuLevel: 'easy' }, { name: 'b', isCPU: true, cpuLevel: 'easy' }]);
      for (let i = 0; i < ply % 30 && !game.isOver(); i++) game.applyCommand(game.current, decide(createGameView(game, game.current), 'easy'));
      if (game.isOver()) continue;
      const col = chooseMove(createGameView(game, game.current), 'easy');
      expect(game.moves()).toContain(col);
    }
  });

  it('ビューだけで決まり、同じ局面なら同じ手になる', () => {
    const v = viewOf(['.......', '.......', '.......', '...R...', '...Y...', '..RY...'], 0, 4);
    expect(chooseMove(v, 'normal')).toBe(chooseMove({ ...v }, 'normal'));
    expect(think(v, 'normal').scored.length).toBe(7);
  });
});

describe('読み', () => {
  it('局面の数で打ち切り、時間は使わない', () => {
    const r = analyze(boardOf(['.......', '.......', '.......', '.......', '.......', '.......']), 1, { depth: 2, maxDepth: 20, nodeLimit: 5000 });
    expect(r.nodes).toBeLessThan(20000);
    expect(r.depth).toBeGreaterThanOrEqual(2);
  });

  it('終盤の読み切りが、枝刈りなしで最後まで読んだ結果と一致する', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const random = createRandom(seed);
      const game = new Game([{ name: 'a' }, { name: 'b' }]);
      // 空きが 9 になるまでランダムに進める（途中で終わったらその局面は飛ばす）
      while (!game.isOver() && game.board.filter(x => !x).length > 9) {
        const moves = game.moves();
        game.applyCommand(game.current, { type: 'drop', col: moves[Math.floor(random() * moves.length)] });
      }
      if (game.isOver()) continue;
      const color = game.seatColor(game.current);
      const exact = analyze(game.board, color, { depth: 1, exact: 9, exactLimit: Infinity });
      expect(exact.exact).toBe(true);
      const best = Math.max(...exact.scored.map(x => x.score));
      const sign = best > WIN / 2 ? 1 : best < -WIN / 2 ? -1 : 0;
      expect(sign).toBe(bruteForce(game.board, color) || 0);
    }
  });
});
