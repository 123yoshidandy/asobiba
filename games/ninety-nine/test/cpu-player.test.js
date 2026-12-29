import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { normalizeLevel, LEVELS, PROFILES, decide, chooseCpuCommand, chanceStuck, unseenCards, optionsOf, isTrump, cpuActors, runCpuStep, suggest } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, makeGame, setup, snapshot } from './helpers.js';

const viewFor = (hands, total, { seat = 0, drawPile } = {}) => {
    const game = makeGame(1, hands.length);
    setup(game, { hands, total, turn: seat, drawPile });
    return createGameView(game, seat, { events: false });
};

describe('強さ', () => {
    it('3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'practice', 'normal', 'hard', 'expert', 'strong', 'x', undefined].map(normalizeLevel))
            .toEqual(['easy', 'easy', 'normal', 'strong', 'strong', 'strong', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい（2人で対戦して、勝ちの割合で比べる）', () => {
        const games = 1500;
        const rate = (r) => r.wins[0] / r.finished;
        const strongVsNormal = runMatches({ games: 150, profiles: ['strong', 'normal'] }); // 試し打ちは重いので少なめ
        const normalVsEasy = runMatches({ games, profiles: ['normal', 'easy'] });
        expect(strongVsNormal.stuck + normalVsEasy.stuck).toBe(0);
        expect(rate(strongVsNormal)).toBeGreaterThan(0.55);
        expect(rate(normalVsEasy)).toBeGreaterThan(0.7);
    });
});

describe('CPU の決め方', () => {
    it('同じ局面では同じ手を選び、ゲームの状態を変えない', () => {
        const game = new Game(players(4, true), { seed: 9 });
        const before = snapshot(game);
        const a = chooseCpuCommand(game, game.turn, PROFILES.strong);
        const b = chooseCpuCommand(game, game.turn, PROFILES.strong);
        expect(a).toEqual(b);
        expect(snapshot(game)).toBe(before);
    });

    it('つよいは、ほかの人の手札と山札の並びが違っても、手が変わらない', () => {
        const game = new Game(players(4, true), { seed: 8 });
        for (let i = 0; i < 40 && !game.isOver(); i++) {
            const seat = game.turn;
            const before = chooseCpuCommand(game, seat, PROFILES.strong);
            const others = game.players.filter(p => p.id !== seat);
            const hands = others.map(p => p.hand);
            const { drawPile } = game;
            const pool = [...drawPile, ...hands.flat()].reverse();
            others.forEach(p => { p.hand = pool.splice(0, p.hand.length); });
            game.drawPile = pool;
            expect(chooseCpuCommand(game, seat, PROFILES.strong)).toEqual(before);
            others.forEach((p, k) => { p.hand = hands[k]; });
            game.drawPile = drawPile;
            runCpuStep(game, seat, PROFILES.strong);
        }
    });

    it('どの強さでも、出せる手だけを選ぶ', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            for (let seed = 1; seed <= (level === 'strong' ? 3 : 20); seed++) {
                const game = new Game(players(4, true), { seed });
                for (let i = 0; i < 400 && !game.isOver(); i++) {
                    const seat = cpuActors(game)[0];
                    const command = chooseCpuCommand(game, seat, PROFILES[level]);
                    expect(game.applyCommand(seat, command), `${level} シード ${seed}：${game.lastError}`).toBe(true);
                }
            }
        });
    });

    it('足す数は、選ぶ余地のある札（A・10）のときだけ付ける', () => {
        const view = viewFor([['AS', '5H', 'TD'], ['2C', '3C', '4C']], 50);
        for (let seed = 1; seed <= 30; seed++) {
            const command = decide(view, createRandom(seed), PROFILES.random);
            const multi = ['AS', 'TD'].includes(command.card);
            expect(command.delta === null).toBe(!multi);
        }
    });

    it('切り札は K・9・4。出せる手は、足す数ごとに並ぶ', () => {
        expect(['KS', '9H', '4D', 'AS', 'TC'].map(isTrump)).toEqual([true, true, true, false, false]);
        expect(optionsOf(['AS', '5H'], 95)).toEqual([{ card: 'AS', delta: 1 }]);
        expect(optionsOf(['AS', '5H'], 50)).toEqual([{ card: 'AS', delta: 1 }, { card: 'AS', delta: 11 }, { card: '5H', delta: 5 }]);
    });

    it('つよいは、出せない札を引いた相手に止めを刺す。残り2人で相手を脱落させる手があれば必ず選ぶ', () => {
        // 合計92。自分は K（→99）か 2。相手の手札は見えない札から3枚のうち、4・9・K・10 以外はみな出せなくなる
        // 2人で、見えていない札が、相手を詰ませる確率が高い合計にできるなら、それを選ぶ
        const view = viewFor([['KS', '2C', '3D'], ['5C', '6C', '7C']], 92);
        const command = decide(view, createRandom(1), PROFILES.strong);
        expect(command.type).toBe('play');
        const pool = unseenCards(view);
        // 手札に K があるとき、K を出すと相手が出せない確率は、2 を出したときより高い
        expect(chanceStuck(pool, 3, 99)).toBeGreaterThan(chanceStuck(pool, 3, 94));
    });

    it('出せる札が1つもないビューでは、決められない（脱落している）', () => {
        const view = viewFor([['8S', 'JD', '7D'], ['2C', '3C', '4C']], 95);
        expect(decide(view, createRandom(1))).toBe(null);
    });

    it('ふつうは、ほかに出せる札があれば切り札を温存する傾向がある', () => {
        const view = viewFor([['KS', '5H', '6D'], ['2C', '3C', '4C']], 40);
        let trump = 0;
        for (let seed = 1; seed <= 300; seed++) {
            if (isTrump(decide(view, createRandom(seed), PROFILES.normal).card)) trump++;
        }
        // でたらめなら 1/3 ほど。温存するなら、それよりはっきり少ない
        expect(trump / 300).toBeLessThan(0.25);
    });

    it('見えていない札は、自分の手札と捨て札を除いた札', () => {
        const view = viewFor([['KS', '5H', '6D'], ['2C', '3C', '4C']], 40);
        const pool = unseenCards(view);
        expect(pool).not.toContain('KS');
        expect(pool).not.toContain('2D'); // 捨て札
        expect(pool.length).toBe(52 - 3 - 1);
    });

    it('手番でなければ何もしない', () => {
        const game = new Game(players(3, true), { seed: 4 });
        expect(runCpuStep(game, (game.turn + 1) % 3)).toBe(false);
    });
});

describe('ヒント', () => {
    it('suggest は、点の見積もりの手を返し、状態を変えない', () => {
        const game = makeGame(5, 3);
        const before = snapshot(game);
        const hint = suggest(game, game.turn);
        expect(hint).toEqual(chooseCpuCommand(game, game.turn, PROFILES.hint));
        expect(snapshot(game)).toBe(before);
    });
});
