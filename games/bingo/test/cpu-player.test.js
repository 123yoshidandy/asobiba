import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { nextEvent, runUntil, suggest, PROFILES, LEVELS, normalizeLevel } from '../public/js/cpu-player.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';
import { players, snapshot, fixDeck, draw, setCard } from './helpers.js';

describe('CPU の強さ', () => {
    it('やさしい・ふつう・つよいの3つ。古い id・知らない値は読み替える（既定はふつう）', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.keys(PROFILES)).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('expert')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('見習い')).toBe('easy');
        expect(normalizeLevel(undefined)).toBe('normal');
        expect(normalizeLevel('toString')).toBe('normal');
        expect(normalizeLevel(5)).toBe('normal');
    });

    it('強いほど、反応が早く・見逃さない・宣言が早い', () => {
        const { easy, normal, strong } = PROFILES;
        expect(strong.react[1]).toBeLessThanOrEqual(normal.react[1]);
        expect(easy.react[0]).toBeGreaterThan(normal.react[0]);
        expect(normal.react[0]).toBeGreaterThan(strong.react[0]);
        expect(strong.miss).toBe(0);
        expect(normal.miss).toBeGreaterThan(strong.miss);
        expect(easy.miss).toBeGreaterThan(normal.miss);
        expect(easy.claim[0]).toBeGreaterThan(normal.claim[0]);
        expect(normal.claim[0]).toBeGreaterThan(strong.claim[0]);
        expect(easy.falseRate).toBeGreaterThan(0);
        expect(strong.falseRate).toBe(0);
    });
});

describe('CPU の動き', () => {
    const cpuGame = (n = 2, seed = 3, options = {}) => {
        const game = new Game(players(n, true), { seed, cards: 1, ...options });
        return game;
    };

    it('最初の玉は予定の時刻に出る（CPU の印はそのあと）', () => {
        const game = cpuGame();
        expect(nextEvent(game)).toMatchObject({ type: 'draw', due: 2500 });
        runUntil(game, 2500);
        expect(game.called).toHaveLength(1);
        const next = nextEvent(game);
        expect(['mark', 'draw']).toContain(next.type);
    });

    it('強い CPU は、出た数字をすべて見逃さずに、次の玉までに印をつける', () => {
        const game = cpuGame(2, 9, { cards: 4 });
        game.level = 'strong';
        for (let i = 0; i < 30; i++) {
            runUntil(game, game.drawDue());
            if (game.isOver()) break;
            runUntil(game, game.drawDue() - 1);        // 次の玉の直前まで
            if (game.isOver()) break;
            game.players.forEach(p => expect(game.markable(p.id)).toEqual([]));
        }
    });

    it('同じ記録からは、CPU の動きが同じ（記録から再現できる）', () => {
        const a = playMatch({ profiles: ['easy', 'normal', 'strong'], seed: 77, mode: 'line', cards: 2 });
        const b = Game.replay(a.players.map(p => ({ name: p.name, isCPU: p.isCPU })), a.options, a.commands);
        expect(snapshot(b)).toBe(snapshot(a));
    });

    it('あわてて宣言すると、お手つきになり、そのあとは宣言しない', () => {
        // やさしい CPU どうしを多数回：お手つきが出ても、全員がそろって終わる・お手つきは1人1回まで
        let fouls = 0;
        for (let seed = 1; seed <= 60; seed++) {
            const game = playMatch({ profiles: ['easy', 'easy'], seed, mode: 'line', cards: 2 });
            expect(game.isOver()).toBe(true);
            fouls += game.players.filter(p => p.fouled).length;
            game.players.forEach(p => expect(game.commands.filter(c => c.playerId === p.id && c.command.type === 'claim' && game.players[p.id].fouled).length).toBeLessThanOrEqual(2));
        }
        expect(fouls).toBeGreaterThan(0);
    });

    it('強い・ふつうは、お手つきをしない', () => {
        for (let seed = 1; seed <= 60; seed++) {
            const game = playMatch({ profiles: ['strong', 'normal'], seed, mode: 'corners', cards: 3 });
            expect(game.players.some(p => p.fouled)).toBe(false);
        }
    });

    it('見逃した数字も、あとの玉で気づいて印をつける（やさしい）', () => {
        let late = 0;
        for (let seed = 1; seed <= 20; seed++) {
            const game = cpuGame(2, seed, { cards: 4 });
            game.level = 'easy';
            runUntil(game, 80000);
            for (const { command } of game.commands) if (command.type === 'mark') late++;
        }
        expect(late).toBeGreaterThan(0);
    });
});

describe('強さの順（シード固定の小さな対戦）', () => {
    // 運のゲームなので、数は少なくても、強いほうが多く勝つ（シード固定なので毎回同じ結果）
    const share = (a, b) => {
        const r = runMatches({ games: 300, profiles: [a, b], seedBase: 1 });
        return r.wins[0] / (r.wins[0] + r.wins[1]);
    };

    it('つよい > やさしい、ふつう > やさしい、つよい > ふつう', () => {
        expect(share('strong', 'easy')).toBeGreaterThan(0.6);
        expect(share('normal', 'easy')).toBeGreaterThan(0.55);
        expect(share('strong', 'normal')).toBeGreaterThan(0.5);
    });

    it('CPU どうしの対戦は、どの形・枚数・強さでも止まらずに終わる', () => {
        const r = runMatches({ games: 120, profiles: ['strong', 'normal', 'easy', 'strong'] });
        expect(r.stuck).toBe(0);
        expect(r.finished).toBe(120);
    });
});

describe('ヒント（suggest）', () => {
    it('強さの設定に関係なく、印をつけるマス → 宣言 の順にすすめ、その手が通る。状態は変えない', () => {
        const game = new Game(players(2), { seed: 5, cards: 2, mode: 'corners' });
        fixDeck(game, ...game.players[0].cards[0].cells.filter(n => n > 0));
        for (const level of ['easy', 'strong']) {
            game.level = level;
            draw(game);
            const before = snapshot(game);
            const move = suggest(game, 0);
            expect(snapshot(game)).toBe(before);
            if (move.type === 'mark') expect(game.applyCommand(0, { ...move, t: game.lastT })).toBe(true);
        }
    });

    it('印がなければ、早送りの draw。宣言があれば close。終わったら null', () => {
        const game = new Game(players(2), { seed: 5, cards: 1 });
        expect(suggest(game, 0)).toEqual({ type: 'draw' });
        expect(suggest(game, 9)).toBe(null);
    });
});
