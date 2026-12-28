import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { normalizeLevel, LEVELS, PROFILES, decide, chooseCpuCommand, chanceCanPlay, chainLength, unseenCards, cpuActors, runCpuStep, suggest } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, makeGame, setup, snapshot } from './helpers.js';

const viewFor = (hands, top, { seat = 0, counts = null, suit = null, lacks = null, drew = false } = {}) => {
    const game = makeGame(1, hands.length, 1);
    setup(game, { hands, top, suit: suit ?? undefined, turn: seat });
    game.drew = drew;
    if (lacks) game.lacks = lacks;
    if (counts) counts.forEach((n, i) => { game.players[i].hand = game.players[i].hand.slice(0, n); });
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
        // つよいは読みで時間がかかるので、300局（ふつうに、測った値はおよそ65%）
        const games = 300;
        const rate = (r) => r.wins[0] / r.finished;
        const strongVsNormal = runMatches({ games, profiles: ['strong', 'normal'] });
        const normalVsEasy = runMatches({ games, profiles: ['normal', 'easy'] });
        expect(strongVsNormal.stuck + normalVsEasy.stuck).toBe(0);
        expect(rate(strongVsNormal)).toBeGreaterThan(0.58);
        expect(rate(normalVsEasy)).toBeGreaterThan(0.55);
    }, 180000);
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

    it('どの強さでも、出せる手だけを選ぶ（出せる札がなければ引く）', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            for (let seed = 1; seed <= 20; seed++) {
                const game = new Game(players(3, true), { seed, rounds: 1 });
                for (let i = 0; i < 400 && !game.isOver(); i++) {
                    const seat = cpuActors(game)[0];
                    const command = chooseCpuCommand(game, seat, PROFILES[level]);
                    expect(game.applyCommand(seat, command), `${level} シード ${seed}：${game.lastError}`).toBe(true);
                }
            }
        });
    });

    it('出せる札がなければ引く。引いて出せる札がなければパス', () => {
        expect(decide(viewFor([['2S', '3C'], ['KD'], ['QD']], '9H'), createRandom(1), PROFILES.strong)).toEqual({ type: 'draw' });
        expect(decide(viewFor([['2S', '3C'], ['KD'], ['QD']], '9H', { drew: true }), createRandom(1), PROFILES.strong)).toEqual({ type: 'pass' });
    });

    it('手札が1枚になるなら、必ず出す（8でもよい）', () => {
        const view = viewFor([['8S', '9H'], ['KD', 'QD', 'JD'], ['4D', '5D', '6D']], '9D');
        ['strong', 'normal'].forEach(level => {
            const command = decide(view, createRandom(1), PROFILES[level]);
            expect(command.type).toBe('play');
            expect(command.card).toBe('9H'); // 出せば、8の1枚が残る
        });
        const last = viewFor([['8S'], ['KD', 'QD', 'JD'], ['4D', '5D', '6D']], '9D');
        expect(decide(last, createRandom(1), PROFILES.strong)).toMatchObject({ type: 'play', card: '8S' });
    });

    it('つよい・ふつう：ほかに出せる札があれば、8は出さない', () => {
        const view = viewFor([['8S', '7H', '3C', '2D'], ['KD', 'QD', 'JD'], ['4D', '5D', '6D']], '9H');
        for (let seed = 1; seed <= 20; seed++) {
            expect(decide(view, createRandom(seed), PROFILES.strong)).toMatchObject({ type: 'play', card: '7H' });
            expect(decide(view, createRandom(seed), PROFILES.normal)).toMatchObject({ type: 'play', card: '7H' });
        }
    });

    it('8を出すときは、スートを宣言する', () => {
        const view = viewFor([['8S', '2D', '3C'], ['KD', 'QD', 'JD'], ['4D', '5D', '6D']], '9H');
        ['strong', 'normal', 'random'].forEach(level => {
            const command = decide(view, createRandom(3), PROFILES[level]);
            expect(command.type).toBe('play');
            if (command.card === '8S') expect('SHCD').toContain(command.suit);
        });
        // ふつうは、8だけが出せるとき、残る手札に最も多いスートにする
        expect(decide(viewFor([['8S', 'KC'], ['KD', 'QD', 'JD'], ['4D', '5D', '6D']], '9H'), createRandom(3), PROFILES.normal))
            .toEqual({ type: 'play', card: '8S', suit: 'C' });
    });

    it('つよい：引いたことから分かる持っていないスートを、次の人が出せる確率の見積もりに使う', () => {
        const free = viewFor([['2C', '3C'], ['KD', 'QD'], ['4D', '5D']], '9H');
        const lacking = viewFor([['2C', '3C'], ['KD', 'QD'], ['4D', '5D']], '9H', { lacks: [[], ['H'], []] });
        expect(chanceCanPlay(lacking, 1, '9', 'H')).toBeLessThan(chanceCanPlay(free, 1, '9', 'H'));
        expect(chanceCanPlay(free, 1, '9', 'H')).toBeGreaterThan(0);
        // 見えていない札は、自分の手札と場に出た札を除いた分
        expect(unseenCards(free).length).toBe(52 - 2 - 1);
    });

    it('つよい：手札を続けて何枚出せるかを数える（8は、続きが長くなるスートを宣言する）', () => {
        expect(chainLength(['7H', '7S', 'KS'], '9', 'H')).toBe(3);    // 7H → 7S → KS
        expect(chainLength(['2C', '3D'], '9', 'H')).toBe(0);          // どれも出せない
        expect(chainLength(['8C', '2D'], '9', 'H')).toBe(2);          // 8 でダイヤにして 2D
        expect(chainLength(['2C', '3D', '4C', '5D', '6C', '7D', '8H', 'KS'], '9', 'H')).toBe(null); // 多いときは見ない
    });

    it('つよい：次の人の手札が1枚で、出せないスートが分かっているなら、そのスートにする', () => {
        const view = viewFor([['8S', '2D', '3C'], ['KD'], ['4D', '5D', '6D']], '9H', { suit: 'H', lacks: [[], ['C'], []] });
        // 2D・3C は出せない（9H に対してハート・9 ではない）ので、8だけが出せる
        const command = decide(view, createRandom(1), PROFILES.strong);
        expect(command).toMatchObject({ type: 'play', card: '8S' });
        expect(command.suit).toBe('C');
    });

    it('CPU の1手は、記録の再現を変えない（ゲームの乱数を使わない）', () => {
        const game = new Game(players(3, true), { seed: 5, rounds: 3 });
        for (let i = 0; i < 60 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0]);
        const saved = game.persist();
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });
});

describe('ヒント', () => {
    it('強さの設定に左右されず、つよいの決め方で選ぶ。自分の番でなければ null', () => {
        const hard = new Game(players(3), { seed: 4, cpuLevel: 'strong' });
        const easy = new Game(players(3), { seed: 4, cpuLevel: 'easy' });
        expect(suggest(hard, hard.turn)).toEqual(suggest(easy, easy.turn));
        expect(suggest(hard, (hard.turn + 1) % 3)).toBe(null);
    });
});
