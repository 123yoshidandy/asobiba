import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { decide, runCpuStep, normalizeLevel } from '../public/js/cpu-player.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { T, setBoard, snapshot } from './helpers.js';

const cpus = (n, level = 'normal') => Array.from({ length: n }, (_, i) => ({ name: `C${i}`, isCPU: true, level }));

describe('CPU', () => {
    it('CPU だけの試合が、人数・強さ・シードを変えても最後まで進む', () => {
        [2, 3, 4].forEach(count => ['easy', 'normal', 'strong'].forEach(level => {
            for (let seed = 1; seed <= 4; seed++) {
                const game = playMatch({ count, levels: Array(count).fill(level), seed: seed * 13 + count });
                expect(game.isOver(), `${count}人 ${level} ${seed}`).toBe(true);
                // 108枚がどこかにある（盤・手札・袋）
                expect(game.board.size + game.bag.length + game.players.reduce((s, p) => s + p.hand.length, 0)).toBe(108);
            }
        }));
    });

    it('同じ状態なら同じ手を打ち、CPU の試合も記録から再現できる', () => {
        const a = playMatch({ count: 3, levels: ['normal', 'easy', 'normal'], seed: 77 });
        const b = playMatch({ count: 3, levels: ['normal', 'easy', 'normal'], seed: 77 });
        expect(snapshot(a)).toBe(snapshot(b));
        const saved = JSON.parse(JSON.stringify(a.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(a));
    });

    it('クワークルを作れるなら作る', () => {
        const game = new Game(cpus(2), { seed: 3 });
        setBoard(game, [0, 1, 2, 3, 4].map(s => [s, 0, T(1, s)]));
        game.players[game.current].hand = [T(1, 5), T(2, 0), T(3, 1), T(4, 2), T(5, 3), T(0, 4)];
        const command = decide(game, game.current);
        expect(command.type).toBe('play');
        expect(command.placements.some(p => p.tile === T(1, 5) && (p.x === 5 || p.x === -1) && p.y === 0)).toBe(true);
    });

    it('ふつうは、相手にクワークルを作らせやすい5枚の列を、得点が同じなら避ける', () => {
        const game = new Game(cpus(2), { seed: 3 });
        // 4枚の赤の列。赤のクローバーを伸ばす（5枚の列ができる）か、別の場所で同じ4点を取るか
        setBoard(game, [[0, 0, T(0, 0)], [1, 0, T(0, 1)], [2, 0, T(0, 2)], [3, 0, T(0, 3)],
            [0, 3, T(2, 0)], [1, 3, T(2, 1)], [2, 3, T(2, 2)]]);
        game.players[game.current].hand = [T(0, 5), T(2, 4)];
        const command = decide(game, game.current);
        expect(command.placements[0].tile).toBe(T(2, 4));
    });

    it('置けなければ交換し、袋も空ならパスする', () => {
        const game = new Game(cpus(2), { seed: 3 });
        setBoard(game, [[0, 0, T(0, 0)]]);
        game.players[game.current].hand = [T(1, 1), T(2, 2)];
        expect(decide(game, game.current).type).toBe('trade');
        game.bag = [];
        expect(decide(game, game.current).type).toBe('pass');
        expect(runCpuStep(game)).toBe(true);
    });

    it('旧い強さの id を、やさしい・ふつう・つよいに読み替える', () => {
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect([undefined, null, 'ふしぎ'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal']);
        const game = new Game([{ name: 'A', isCPU: true, level: 'hard' }, { name: 'B', isCPU: true, level: 'expert' }], { seed: 1 });
        expect(game.players.map(p => p.level)).toEqual(['strong', 'strong']);
    });

    it('やさしいは、ふつう・つよいに大きく負ける（固定シードの小さな対戦）', () => {
        const easy = runMatches({ games: 10, count: 2, level: 'mixed', seedBase: 31 });
        expect(easy.byLevel.normal.wins).toBeGreaterThanOrEqual(9);
        expect(easy.byLevel.easy.score).toBeLessThan(easy.byLevel.normal.score * 0.8);
        let strongWins = 0;
        for (let i = 0; i < 10; i++) {
            const game = playMatch({ count: 2, levels: i % 2 ? ['easy', 'strong'] : ['strong', 'easy'], seed: 61 + i });
            if (game.winners.includes(game.players.find(p => p.level === 'strong').id)) strongWins++;
        }
        expect(strongWins).toBeGreaterThanOrEqual(9);
    });

    it('つよいは、ふつうにはっきり勝つ（固定シードの2人戦40試合で6割以上）', () => {
        const r = runMatches({ games: 40, count: 2, level: 'strong-normal' });
        expect(r.finished).toBe(40);
        expect(r.byLevel.strong.wins).toBeGreaterThanOrEqual(24);
        expect(r.byLevel.strong.score).toBeGreaterThan(r.byLevel.normal.score);
    });
});
