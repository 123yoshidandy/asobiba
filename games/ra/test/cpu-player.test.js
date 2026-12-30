import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCommand, tilesValue, normalizeLevel, readOpponents } from '../public/js/cpu-player.js';
import { SEARCH, STYLES } from '../public/js/search.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, newGame, setTiles, setTurn, setSuns } from './helpers.js';

// つよいの先読みは重いので、試合を重ねるテストでは、打ってみる回数を減らす
function withRollouts(rollouts, run) {
    const full = SEARCH.rollouts;
    SEARCH.rollouts = rollouts;
    try {
        return run();
    } finally {
        SEARCH.rollouts = full;
    }
}

describe('CPU どうしの試合', () => {
    it('人数（2〜5）・強さ・シードを変えても、最後まで進む', () => {
        for (const count of [2, 3, 4, 5]) {
            for (const levels of [Array(count).fill('easy'), Array(count).fill('normal'), Array(count).fill('strong'), Array.from({ length: count }, (_, i) => (i % 2 ? 'normal' : 'easy'))]) {
                const games = levels.includes('strong') ? 1 : 6;   // つよいは最後まで打ってみるので、時間がかかる
                const r = withRollouts(8, () => runMatches({ games, count, levels, seedBase: count * 100 }));
                expect(r.stuck, `${count}人 ${levels.join(',')}`).toBe(0);
                expect(r.finished).toBe(games);
            }
        }
    });

    it('やさしい < ふつう < つよい：ふつうはやさしいに大きく勝ち越し、つよいはふつうに勝ち越す（2人・固定シード）', () => {
        const easy = runMatches({ games: 100, count: 2, levels: ['easy', 'normal'] });
        expect(easy.wins[1] / easy.finished).toBeGreaterThan(0.8);
        const a = withRollouts(30, () => runMatches({ games: 8, count: 2, levels: ['strong', 'normal'], seedBase: 1000 }));
        const b = withRollouts(30, () => runMatches({ games: 8, count: 2, levels: ['normal', 'strong'], seedBase: 3000 }));
        expect((a.wins[0] + b.wins[1]) / (a.finished + b.finished)).toBeGreaterThan(0.6);
    });

    it('競りに出さない相手が続くと、そう見立てる', () => {
        const game = new Game(players(3, true), { seed: 2 });
        // だれもラー宣言せず、出さなければならないとき以外は見送る
        for (let i = 0; i < 200 && !game.isOver() && game.epoch === 1; i++) {
            const seat = game.actors()[0];
            if (game.phase === 'disaster') game.applyCommand(seat, chooseCommand(game, seat, 'normal'));
            else if (game.phase === 'play') game.applyCommand(seat, { type: game.auctionTrack.length < 8 ? 'draw' : 'ra' });
            else if (game.mustBid(seat)) game.applyCommand(seat, { type: 'bid', sun: Math.min(...game.players[seat].suns.filter(s => s.up).map(s => s.value)) });
            else game.applyCommand(seat, { type: 'pass' });
        }
        const waiting = (weights) => weights.reduce((sum, w, i) => sum + (STYLES[i].bidAt >= 4 ? w : 0), 0);
        const prior = waiting(STYLES.map(style => style.weight));
        readOpponents(game).forEach(weights => expect(waiting(weights)).toBeGreaterThan(prior));
    });

    it('旧い強さの id を、やさしい・ふつう・つよいに読み替える', () => {
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect([undefined, null, 'ふしぎ'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal']);
    });
});

describe('CPU の判断', () => {
    it.each(['normal', 'strong'])('袋の並びとほかの人の裏の太陽駒が変わっても、同じ手を選ぶ（のぞかない・%s）', (level) => {
        for (let seed = 1; seed <= 20; seed++) {
            const a = new Game(players(3, true).map(p => ({ ...p, cpuLevel: 'normal' })), { seed });
            let guard = 0;
            while (!a.isOver() && guard++ < 20 + seed * 5) {
                const seat = a.actors()[0];
                a.applyCommand(seat, chooseCommand(a, seat));
            }
            if (a.isOver()) continue;
            const seat = a.actors()[0];
            const b = Game.replay(a.persist().players, a.options, a.persist().commands);
            b.bag.reverse();
            b.players.filter(p => p.id !== seat).forEach(p => p.suns.filter(s => !s.up).forEach(s => { s.value = 1; }));
            expect(chooseCommand(b, seat, level)).toEqual(chooseCommand(a, seat, level));
        }
    });

    it('見積もり：3種類目の文明は高く、災害は低い', () => {
        const game = newGame(3);
        setTiles(game, 0, { art: 1, writing: 1 });
        const view = createGameView(game, 0);
        expect(tilesValue(view, 0, ['religion'])).toBeGreaterThan(4);
        setTiles(game, 0, { pyramid: 3, temple: 2 });
        expect(tilesValue(createGameView(game, 0), 0, ['earthquake'])).toBeLessThan(0);
    });

    it('価値の高いトラックで、競りに勝てるならラー宣言する', () => {
        const game = newGame(3);
        game.players[0].isCPU = true;
        game.players[0].cpuLevel = 'normal';
        setSuns(game, 0, [13, 8, 5, 2]);
        setSuns(game, 1, [12, 9, 6, 3]);
        setSuns(game, 2, [11, 10, 7, 4]);
        setTurn(game, 0);
        game.auctionTrack = ['gold', 'gold', 'god', 'astronomy', 'writing', 'art'];
        expect(chooseCommand(game, 0)).toEqual({ type: 'ra' });
    });
});
