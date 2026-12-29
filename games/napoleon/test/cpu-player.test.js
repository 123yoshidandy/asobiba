import { describe, it, expect } from 'vitest';
import {
    PROFILES, LEVELS, normalizeLevel, cpuActors, runCpuStep, chooseCpuCommand, decideBid, decideDiscard, decideAdjutant, decidePlay,
    handPower, estimateFaces, suggest
} from '../public/js/cpu-player.js';
import { JOKER, isFace, outranks, mightyOf, rightJackOf, SUITS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, setupPlay, snapshot } from './helpers.js';

const random = () => createRandom(1);

// ナポレオンになる前の、宣言の場面（手札を決める）
const viewWith = (hand, highest = null, redeals = 0) => ({ phase: 'bid', hand, highest, redeals, you: 0 });

describe('強さの名前', () => {
    it('やさしい・ふつう・つよいの3段階。古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        ['hard', 'expert', 'master', 'strong'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
        ['practice', 'novice', 'easy'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        [undefined, null, 'normal', 'xyz', 3].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
    });
});

describe('宣言の目安（手札の強さ）', () => {
    const strongHand = ['AS', JOKER, 'JH', 'JD', 'AH', 'KH', 'QH', '9H', 'AD', '3C'];
    const weakHand = ['2S', '3S', '4D', '5D', '6C', '7C', '8H', '9H', '3H', '4H'];

    it('強い札を持つほど、取れそうな絵札が多い', () => {
        expect(handPower(strongHand, 'H')).toBeGreaterThan(handPower(weakHand, 'H') + 6);
        expect(estimateFaces(strongHand, 'H')).toBeGreaterThan(estimateFaces(weakHand, 'H'));
        expect(estimateFaces(strongHand, 'H')).toBeGreaterThanOrEqual(16);
        expect(estimateFaces(weakHand, 'H')).toBeLessThan(13);
    });

    it('切り札のマークで、見積もりが変わる（正ジャックのマークが高い）', () => {
        expect(estimateFaces(strongHand, 'H')).toBeGreaterThan(estimateFaces(strongHand, 'C'));
    });

    it('強い手札なら宣言し、弱い手札はパスする（強い手札は、持つ札が多いマークを選ぶ）', () => {
        const strong = decideBid(viewWith(strongHand), random(), PROFILES.strong);
        expect(strong.type).toBe('bid');
        expect(strong.suit).toBe('H');
        expect(decideBid(viewWith(weakHand), random(), PROFILES.strong)).toEqual({ type: 'pass' });
    });

    it('今の宣言より強い宣言しかしない。強すぎる宣言にはパスする', () => {
        const high = { seat: 1, count: 15, suit: 'S' };
        const bid = decideBid(viewWith(strongHand, high), random(), PROFILES.strong);
        if (bid.type === 'bid') expect(outranks(bid, high)).toBe(true);
        expect(decideBid(viewWith(strongHand, { seat: 1, count: 20, suit: 'N' }), random(), PROFILES.strong)).toEqual({ type: 'pass' });
    });
});

describe('捨てる札と副官の指名', () => {
    it('特別な札・切り札・絵札は残し、絵札のない短いマークを捨てる', () => {
        const hand = ['AS', JOKER, 'JH', 'AH', 'KH', '9H', 'AD', 'QD', '3C', '4C', '2D', '5S', '8S'];
        const view = { hand, contract: { seat: 0, count: 14, suit: 'H' }, discards: [] };
        const out = decideDiscard(view, random(), PROFILES.strong);
        expect(out.length).toBe(3);
        expect(new Set(out).size).toBe(3);
        out.forEach(c => expect(hand).toContain(c));
        expect(out).not.toContain('AS');
        expect(out).not.toContain(JOKER);
        expect(out.some(isFace)).toBe(false);
        expect(out).toContain('3C');
        expect(out).toContain('4C');
    });

    it('副官には、自分が持たない一番強い札を指名する（マイティ → 正ジャック → ジョーカー）', () => {
        const base = (hand) => ({ hand, contract: { seat: 0, count: 14, suit: 'H' }, discards: [] });
        expect(decideAdjutant(base(['2H', 'JH', JOKER]), random(), PROFILES.strong)).toBe('AS');
        expect(decideAdjutant(base(['AS', JOKER]), random(), PROFILES.strong)).toBe('JH');
        expect(decideAdjutant(base(['AS', 'JH']), random(), PROFILES.strong)).toBe(JOKER);
        expect(decideAdjutant(base(['AS', 'JH', JOKER, 'JD', 'AH', 'KH', 'QH']), random(), PROFILES.strong)).toBe('AD');
        expect(decideAdjutant({ ...base(['2H']), discards: ['AS'] }, random(), PROFILES.strong)).toBe('JH');
    });

    it('切り札がスペードなら、マイティはハートのA', () => {
        const view = { hand: ['2H'], contract: { seat: 0, count: 14, suit: 'S' }, discards: [] };
        expect(decideAdjutant(view, random(), PROFILES.strong)).toBe(mightyOf('S'));
        expect(mightyOf('S')).toBe('AH');
    });
});

describe('出す札', () => {
    const hands = (extra = {}) => ({
        hands: [['AD', '3D', '2S', 'KC'], ['KD', '9H', 'QS', 'TC'], ['4H', '5H', JOKER, '6C'], ['JC', '7C', '8C', '2C'], ['3H', '4D', '5D', '6D']],
        ...extra
    });

    it('どの強さでも、出せる札だけを出す', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            for (let seed = 1; seed <= 20; seed++) {
                const game = makeGame(seed);
                setupPlay(game, { ...hands(), turn: 0, adjutant: { card: 'AH', seat: 1 } });
                const seat = game.turn;
                const command = chooseCpuCommand(game, seat, PROFILES[level]);
                expect(game.legalFor(seat), `${level} ${seed}`).toContain(command.card);
                expect(game.applyCommand(seat, command)).toBe(true);
            }
        });
    });

    it('ジョーカーで始めるときは、出させるマークも決める', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [[JOKER], ['KD'], ['4H'], ['JC'], ['3H']].map(h => h.concat(['2S'])), turn: 0, adjutant: { card: 'AH', seat: 1 } });
        game.players[0].hand = [JOKER];
        const view = createGameView(game, 0, { events: false });
        const command = decidePlay(view, random(), PROFILES.strong);
        expect(command.card).toBe(JOKER);
        expect(SUITS).toContain(command.suit);
    });

    it('最後に出す人は、絵札が乗っているトリックを、一番安い札で取る', () => {
        const game = makeGame(1);
        setupPlay(game, {
            hands: [['AD', '3D'], ['KD', '9H'], ['4H', '2S'], ['JC', '7C'], ['QS', '5D']], turn: 0, trump: 'H', adjutant: { card: 'AH', seat: 4 }, napoleon: 0
        });
        // 0 が AD、1 が KD、2 が 4H（切り札）、3 が 7C、4 が出す番
        ['AD', 'KD', '4H', '7C'].forEach(c => game.applyCommand(game.turn, { type: 'play', card: c }));
        const view = createGameView(game, 4, { events: false });
        const command = decidePlay(view, random(), PROFILES.strong);
        expect(view.legal).toEqual(['5D']);
        expect(command.card).toBe('5D');
    });

    it('マイティを、絵札のないトリックに使わない', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['2D', '3D', '4D'], ['AS', '3C', '9D'], ['5C', '6C', '7C'], ['8C', '9C', '2C'], ['3S', '4S', '5S']], turn: 0, napoleon: 0, adjutant: { card: 'AH', seat: 4 } });
        ['2D'].forEach(c => game.applyCommand(game.turn, { type: 'play', card: c }));
        const view = createGameView(game, 1, { events: false });
        const command = decidePlay(view, random(), PROFILES.strong);
        expect(command.card).not.toBe('AS');
    });
});

describe('つよいの試し打ち', () => {
    it('ほかの人の手札と捨てた札が違っても、手は変わらない', () => {
        const game = makeGame(4);
        for (let i = 0; i < 80 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            if (game.phase === 'play' && i % 3 === 0) {
                const before = chooseCpuCommand(game, seat, PROFILES.strong);
                const others = game.players.filter(p => p.id !== seat);
                const kept = others.map(p => p.hand);
                const discards = game.discards;
                const hidden = seat === game.napoleon ? [] : discards;
                const pool = [...others.flatMap(p => p.hand), ...hidden].reverse();
                others.forEach(p => { p.hand = pool.splice(0, p.hand.length); });
                if (seat !== game.napoleon) game.discards = pool;
                expect(chooseCpuCommand(game, seat, PROFILES.strong)).toEqual(before);
                others.forEach((p, k) => { p.hand = kept[k]; });
                game.discards = discards;
            }
            runCpuStep(game, seat, PROFILES.hint);
        }
    });
});

describe('CPU が最後まで進める', () => {
    it.each([1, 2, 3])('全員 CPU で、どの強さでも最後まで進む（シード %i）', (seed) => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            const game = playMatch({ profiles: Array(5).fill(level), seed, rounds: 3, rules: { jokerKiller: true, same2: true, firstTrick: true } });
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

    it('CPU の判断は、見えるものだけで決まる（ほかの人の手札を変えても同じ）', () => {
        const a = makeGame(5);
        const b = makeGame(5);
        b.players[3].hand = [...a.players[4].hand];
        const before = snapshot(a);
        const x = chooseCpuCommand(a, 0, PROFILES.strong);
        const y = chooseCpuCommand(b, 0, PROFILES.strong);
        expect(x).toEqual(y);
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
        expect(r.scores[0]).toBeGreaterThan(r.scores[1] + 3);
    });

    it('つよいは、やさしいよりはっきり強い', () => {
        const r = mean(['strong', 'easy', 'easy', 'easy', 'easy'], 6); // 試し打ちは重いので少なめ
        expect(r.scores[0]).toBeGreaterThan(r.scores[1] + 3);
    });

    it('つよいは、ふつうに勝ち越す', () => {
        const r = mean(['strong', 'normal', 'normal', 'normal', 'normal'], 24);
        expect(r.scores[0]).toBeGreaterThan(Math.max(...r.scores.slice(1)));
    });
});

describe('ナポレオンに宣言の目安を渡す', () => {
    it('ナポレオンの宣言は、ほとんどの手札で13〜16枚', () => {
        const counts = [];
        for (let seed = 1; seed <= 20; seed++) {
            const game = playMatch({ profiles: Array(5).fill('hint'), seed, rounds: 3 }); // 宣言は、つよいと同じ（試し打ちは出すときだけ）
            game.events.filter(e => e.type === 'roundEnd').forEach(e => counts.push(e.declared));
        }
        expect(Math.min(...counts)).toBeGreaterThanOrEqual(13);
        expect(counts.filter(c => c <= 16).length / counts.length).toBeGreaterThan(0.9);
    });
});

describe('ヒント（suggest）', () => {
    it('宣言・捨てる・指名・出すの番に、手を返す。状態は変えない', () => {
        const game = makeGame(3);
        const state = () => snapshot(game);
        const before = state();
        const seat = game.actors()[0];
        const bid = suggest(game, seat);
        expect(['bid', 'pass']).toContain(bid.type);
        expect(state()).toBe(before);
        expect(suggest(game, (seat + 1) % 5)).toBe(null);
    });
});
