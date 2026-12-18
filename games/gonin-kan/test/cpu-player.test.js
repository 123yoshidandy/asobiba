import { describe, it, expect } from 'vitest';
import {
    PROFILES, LEVELS, normalizeLevel, runCpuStep, chooseCpuCommand, decidePlay, kankeiOdds, holdCost, suggest
} from '../public/js/cpu-player.js';
import { JOKER, SUITS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, setupPlay, snapshot } from './helpers.js';

const random = () => createRandom(1);

describe('強さの名前', () => {
    it('やさしい・ふつう・つよいの3段階。古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        ['hard', 'expert', 'master', 'strong'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
        ['practice', 'novice', 'easy'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        [undefined, null, 'normal', 'xyz', 3].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
    });
});

describe('出す札', () => {
    const hands = [['AD', '3D', '2S', 'KC'], ['KD', '9H', 'QS', 'TC'], ['4H', '5H', JOKER, '6C'], ['JC', '7C', '8C', '3C'], ['3H', '4D', '5D', '6D']];

    it('どの強さでも、出せる札だけを出す', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            for (let seed = 1; seed <= 20; seed++) {
                const game = makeGame(seed);
                setupPlay(game, { hands, turn: 0, kankei: [0, 2], trickNo: 7 });
                const seat = game.turn;
                const command = chooseCpuCommand(game, seat, PROFILES[level]);
                expect(game.legalFor(seat), `${level} ${seed}`).toContain(command.card);
                expect(game.applyCommand(seat, command)).toBe(true);
            }
        });
    });

    it('ジョーカーで始めるときは、出させるマークも決める', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [[JOKER, '3D'], ['KD', '2S'], ['4H', '5H'], ['JC', '7C'], ['3H', '4D']], turn: 0, kankei: [0, 2], trickNo: 9 });
        const command = decidePlay(createGameView(game, 0, { events: false }), random(), PROFILES.strong);
        expect(command.card).toBe(JOKER);
        expect(SUITS).toContain(command.suit);
    });

    it('最後に出す人は、点札が乗っているトリックを、一番安い札で取る', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['AD', '3D'], ['KD', '9H'], ['4H', '2S'], ['JC', '7C'], ['QS', '5D']], turn: 0, trump: 'H', kankei: [4, 3], trickNo: 9 });
        ['AD', 'KD', '4H', '7C'].forEach(c => game.applyCommand(game.turn, { type: 'play', card: c }));
        const view = createGameView(game, 4, { events: false });
        const command = decidePlay(view, random(), PROFILES.strong);
        expect(view.legal).toEqual(['5D']);
        expect(command.card).toBe('5D');
    });

    it('ジョーカーを、点札のないトリックに使わない', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['2D', '3D', '4D'], [JOKER, '3C', '9D'], ['5C', '6C', '7C'], ['8C', '9C', '2S'], ['3S', '4S', '5S']], turn: 0, kankei: [1, 4], trickNo: 8 });
        game.applyCommand(0, { type: 'play', card: '2D' });
        const command = decidePlay(createGameView(game, 1, { events: false }), random(), PROFILES.strong);
        expect(command.card).not.toBe(JOKER);
        expect(holdCost(JOKER, 'H')).toBeGreaterThan(holdCost('AD', 'H'));
    });
});

describe('関係の推理', () => {
    const odds = (view, profile = PROFILES.strong) => kankeiOdds(view, Array.from({ length: 5 }, () => new Set()), profile);

    it('自分が関係なら、相方だけが関係（1）', () => {
        const game = makeGame(3);
        const seat = game.kankei[0];
        const o = odds(createGameView(game, seat, { events: false }));
        expect(o[game.kankei[1]]).toBe(1);
        expect(o.reduce((s, v) => s + v, 0)).toBe(1);
    });

    it('無関係なら、まだわからない相手の関係の見込みを、2人分に配る', () => {
        const game = makeGame(3);
        const seat = [0, 1, 2, 3, 4].find(s => !game.isKankei(s));
        const o = odds(createGameView(game, seat, { events: false }));
        expect(o[seat]).toBe(0);
        expect(o.reduce((s, v) => s + v, 0)).toBeCloseTo(2);
    });

    it('わかった関係は 1。もう1人を、残りの人から絞る', () => {
        const game = makeGame(3);
        const seat = [0, 1, 2, 3, 4].find(s => !game.isKankei(s));
        game.revealed = [game.kankei[0]];
        const o = odds(createGameView(game, seat, { events: false }));
        expect(o[game.kankei[0]]).toBe(1);
        expect(o.reduce((s, v) => s + v, 0)).toBeCloseTo(2);
    });

    it('2人ともわかっていれば、残りは 0', () => {
        const game = makeGame(3, { rules: { open: true } });
        const seat = [0, 1, 2, 3, 4].find(s => !game.isKankei(s));
        const o = odds(createGameView(game, seat, { events: false }));
        game.kankei.forEach(s => expect(o[s]).toBe(1));
        expect(o.reduce((s, v) => s + v, 0)).toBe(2);
    });
});

describe('CPU が最後まで進める', () => {
    it.each([1, 2, 3])('全員 CPU で、どの強さでも最後まで進む（シード %i）', (seed) => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            const game = playMatch({ profiles: Array(5).fill(level), seed, rounds: 3, rules: { open: seed === 2 } });
            expect(game.isOver(), level).toBe(true);
            expect(game.players.reduce((s, p) => s + p.score, 0)).toBe(0);
        });
    });

    it('決めた手が断られても、単純な手で進む', () => {
        const game = makeGame(1);
        const seat = game.actors()[0];
        expect(runCpuStep(game, seat, { sensible: 0 })).toBe(true);
        expect(runCpuStep(game, 4, PROFILES.strong)).toBe(false); // 手番でない席
    });

    it('CPU の判断は、見えるものだけで決まる（ほかの人の手札を入れ替えても同じ。関係の2人は入れ替えない）', () => {
        const a = makeGame(5);
        const seat = a.turn;
        const b = makeGame(5);
        // 自分と関係でない2人の手札を入れ替える（枚数は同じ）
        const others = [0, 1, 2, 3, 4].filter(s => s !== seat && !a.isKankei(s));
        const [x, y] = others;
        [b.players[x].hand, b.players[y].hand] = [b.players[y].hand, b.players[x].hand];
        const before = snapshot(a);
        const viewOf = (game) => createGameView(game, seat, { events: false });
        expect(decidePlay(viewOf(a), createRandom(9), PROFILES.strong)).toEqual(decidePlay(viewOf(b), createRandom(9), PROFILES.strong));
        expect(snapshot(a)).toBe(before);
    });
});

describe('強さの差（小さな CPU 同士の対戦で、決まった値で確かめる）', () => {
    // 席を回して、1人だけ違う強さにする。点の平均を比べる
    const mean = (profiles, games = 60) => {
        const r = runMatches({ games, profiles, rounds: 3 });
        return { scores: r.scores.map(s => s.reduce((a, b) => a + b, 0) / s.length), stuck: r.stuck };
    };

    it('ふつうは、やさしいより強い', () => {
        const r = mean(['normal', 'easy', 'easy', 'easy', 'easy']);
        expect(r.stuck).toBe(0);
        expect(r.scores[0]).toBeGreaterThan(r.scores[1]);
    });

    it('つよいは、やさしいよりはっきり強い', () => {
        const r = mean(['strong', 'easy', 'easy', 'easy', 'easy']);
        expect(r.scores[0]).toBeGreaterThan(r.scores[1] + 1);
    });

    it('つよいは、ふつうに勝ち越す', () => {
        const r = mean(['strong', 'normal', 'normal', 'normal', 'normal'], 600);
        expect(r.scores[0]).toBeGreaterThan(Math.max(...r.scores.slice(1)));
    }, 180000);
});

describe('ヒント（suggest）', () => {
    it('手番の人に、出す札を返す。状態は変えない', () => {
        const game = makeGame(3);
        const before = snapshot(game);
        const seat = game.actors()[0];
        const command = suggest(game, seat);
        expect(command.type).toBe('play');
        expect(game.legalFor(seat)).toContain(command.card);
        expect(snapshot(game)).toBe(before);
        expect(suggest(game, (seat + 1) % 5)).toBe(null);
    });
});
