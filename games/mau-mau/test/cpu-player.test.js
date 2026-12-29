import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { normalizeLevel, LEVELS, PROFILES, decide, chooseCpuCommand, chanceCanPlay, chanceHasSeven, chainLength, unseenCards, cpuActors, runCpuStep, suggest } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, makeGame, setup, snapshot } from './helpers.js';

const viewFor = (hands, top, { seat = 0, counts = null, suit = null, lacks = null, drew = false, pending = 0, mauMissed = null, extra = {} } = {}) => {
    const game = makeGame(1, hands.length, 1, extra);
    setup(game, { hands, top, suit: suit ?? undefined, turn: seat, pending });
    game.mauMissed = mauMissed;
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
        const rate = (r) => r.wins[0] / r.finished;
        const strongVsNormal = runMatches({ games: 60, profiles: ['strong', 'normal'] }); // 試し打ちは重いので少なめ
        const normalVsEasy = runMatches({ games: 1000, profiles: ['normal', 'easy'] });
        expect(strongVsNormal.stuck + normalVsEasy.stuck).toBe(0);
        expect(rate(strongVsNormal)).toBeGreaterThan(0.52);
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

    it('どの強さでも、出せる手だけを選ぶ（出せる札がなければ引く）', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            for (let seed = 1; seed <= 20; seed++) {
                const game = new Game(players(3, true), { seed, rounds: 1, deckSize: seed % 2 ? 32 : 52, skipRank: seed % 3 ? '8' : 'A' });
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

    it('手札が1枚になるなら、必ず出す（Jでもよい）', () => {
        const view = viewFor([['JS', '9H'], ['KD', 'QD', 'TD'], ['4D', '5D', '6D']], '9D');
        ['strong', 'normal'].forEach(level => {
            const command = decide(view, createRandom(1), PROFILES[level]);
            expect(command.type).toBe('play');
            expect(command.card).toBe('9H'); // 出せば、Jの1枚が残る
        });
        const last = viewFor([['JS'], ['KD', 'QD', 'TD'], ['4D', '5D', '6D']], '9D');
        expect(decide(last, createRandom(1), PROFILES.strong)).toMatchObject({ type: 'play', card: 'JS' });
    });

    it('つよい・ふつう：ほかに出せる札があれば、Jは出さない', () => {
        const view = viewFor([['JS', 'KH', '9C', '2D'], ['KD', 'QD', 'TD'], ['4D', '5D', '6D']], '9H');
        for (let seed = 1; seed <= 20; seed++) {
            expect(decide(view, createRandom(seed), PROFILES.strong).card).not.toBe('JS');
            expect(decide(view, createRandom(seed), PROFILES.normal).card).not.toBe('JS');
        }
    });

    it('ふつう：特殊札は温存する。ふつうの札がなければ、7・休み札・Jの順', () => {
        const hands = (mine) => [mine, ['KD', 'QD', 'TD'], ['4D', '5D', '6D']];
        for (let seed = 1; seed <= 20; seed++) {
            expect(decide(viewFor(hands(['7H', '8H', 'JH', 'KH']), '9H'), createRandom(seed), PROFILES.normal).card).toBe('KH');
            expect(decide(viewFor(hands(['7H', '8H', 'JH']), '9H'), createRandom(seed), PROFILES.normal).card).toBe('7H');
            expect(decide(viewFor(hands(['8H', 'JH']), '9H'), createRandom(seed), PROFILES.normal).card).toBe('8H');
            expect(decide(viewFor(hands(['JH', 'AS']), '9H', { extra: { skipRank: 'A' } }), createRandom(seed), PROFILES.normal).card).toBe('JH');
        }
    });

    it('Jを出すときは、スートを宣言する', () => {
        const view = viewFor([['JS', '2D', '3C'], ['KD', 'QD', 'TD'], ['4D', '5D', '6D']], '9H');
        ['strong', 'normal', 'random'].forEach(level => {
            const command = decide(view, createRandom(3), PROFILES[level]);
            expect(command.type).toBe('play');
            if (command.card === 'JS') expect('SHCD').toContain(command.suit);
        });
        // ふつうは、Jだけが出せるとき、残る手札に最も多いスートにする
        expect(decide(viewFor([['JS', 'KC'], ['KD', 'QD', 'TD'], ['4D', '5D', '6D']], '9H'), createRandom(3), PROFILES.normal))
            .toEqual({ type: 'play', card: 'JS', suit: 'C', mau: true });
    });

    it('7が重なったとき：返せるなら（ふつうは必ず）返し、返せなければ引く', () => {
        const hands = (mine) => [mine, ['KD', 'QD', 'TD'], ['4D', '5D', '6D']];
        for (let seed = 1; seed <= 10; seed++) {
            expect(decide(viewFor(hands(['7S', 'KD']), '7H', { pending: 2 }), createRandom(seed), PROFILES.normal)).toMatchObject({ type: 'play', card: '7S' });
            ['normal', 'strong', 'random'].forEach(level => {
                expect(decide(viewFor(hands(['9S', 'KD']), '7H', { pending: 2 }), createRandom(seed), PROFILES[level])).toEqual({ type: 'draw' });
            });
        }
    });

    it('ヒント：返しても、次の人がほぼ確実に7で返し返してくるなら、引く（罰が大きいとき）', () => {
        // 2人。相手はスペード・ハートを持っていないと分かっている（残りはクラブ・ダイヤで、7が2枚ある）ので、7で返し返される見込みが高い
        const view = viewFor([['7S', 'KC'], ['AD', 'AH', 'AC', 'AS', 'KD', 'KH', 'QD', 'QH']], '7H', { pending: 6, lacks: [[], ['S', 'H']] });
        expect(chanceHasSeven(view, 1)).toBeGreaterThan(0.7);
        expect(decide(view, createRandom(1), PROFILES.hint)).toEqual({ type: 'draw' });
        // 次の人の手札が1枚で、7を持つ見込みが小さいなら、返す
        const safe = viewFor([['7S', 'KC'], ['AD']], '7H', { pending: 2, lacks: [[], ['S', 'D', 'C', 'H']] });
        expect(decide(safe, createRandom(1), PROFILES.hint)).toMatchObject({ type: 'play', card: '7S' });
    });

    it('マウ：手札が1枚になる札を出すとき、ふつう・つよいは必ず宣言する。やさしい（でたらめ）は忘れることがある', () => {
        const view = viewFor([['9H', 'KC'], ['KD', 'QD', 'TD'], ['4D', '5D', '6D']], '9D');
        ['strong', 'normal'].forEach(level => {
            for (let seed = 1; seed <= 20; seed++) expect(decide(view, createRandom(seed), PROFILES[level]).mau).toBe(true);
        });
        const flags = new Set();
        for (let seed = 1; seed <= 60; seed++) flags.add(decide(view, createRandom(seed), PROFILES.random).mau);
        expect(flags).toEqual(new Set([true, false]));
        const many = viewFor([['9H', 'KC', '2C'], ['KD', 'QD', 'TD'], ['4D', '5D', '6D']], '9D');
        expect(decide(many, createRandom(1), PROFILES.strong).mau).toBe(false);
    });

    it('マウの言い忘れ：ふつう・つよいは、必ず指摘する。でたらめは、見逃すことがある', () => {
        const view = viewFor([['9H', 'KC'], ['KD'], ['4D', '5D', '6D']], '9D', { mauMissed: 1 });
        expect(view.catchable).toBe(true);
        ['strong', 'normal'].forEach(level => {
            for (let seed = 1; seed <= 20; seed++) expect(decide(view, createRandom(seed), PROFILES[level])).toEqual({ type: 'catch' });
        });
        const kinds = new Set();
        for (let seed = 1; seed <= 60; seed++) kinds.add(decide(view, createRandom(seed), PROFILES.random).type);
        expect(kinds).toEqual(new Set(['catch', 'play']));
        expect(viewFor([['9H', 'KC'], ['KD'], ['4D']], '9D').catchable).toBe(false);
    });

    it('ヒント：休み札は、次の人の手札が少ないときに出す。2人なら、続けて出せる', () => {
        // 次の席（1）が1枚：休み札（8H）で止める
        const view = viewFor([['8H', 'KH', '2H', 'AD'], ['KD'], ['4D', '5D', '6D']], '9H');
        expect(decide(view, createRandom(1), PROFILES.hint)).toMatchObject({ type: 'play', card: '8H' });
    });

    it('つよい：引いたことから分かる持っていないスートを、次の人が出せる確率の見積もりに使う', () => {
        const free = viewFor([['7C', '8C'], ['KD', 'QD'], ['TD', 'AD']], '9H');
        const lacking = viewFor([['7C', '8C'], ['KD', 'QD'], ['TD', 'AD']], '9H', { lacks: [[], ['H'], []] });
        expect(chanceCanPlay(lacking, 1, '9', 'H')).toBeLessThan(chanceCanPlay(free, 1, '9', 'H'));
        expect(chanceCanPlay(free, 1, '9', 'H')).toBeGreaterThan(0);
        expect(chanceHasSeven(free, 1)).toBeGreaterThan(0);
        // 見えていない札は、自分の手札と場に出た札を除いた分（32枚と52枚）
        expect(unseenCards(free).length).toBe(32 - 2 - 1);
        expect(unseenCards(viewFor([['7C', '8C'], ['KD', 'QD'], ['TD', 'AD']], '9H', { extra: { deckSize: 52 } })).length).toBe(52 - 2 - 1);
    });

    it('つよい：手札を続けて何枚出せるかを数える（Jは、続きが長くなるスートを宣言する）', () => {
        expect(chainLength(['7H', '7S', 'KS'], '9', 'H')).toBe(3);    // 7H → 7S → KS
        expect(chainLength(['2C', '3D'], '9', 'H')).toBe(0);          // どれも出せない
        expect(chainLength(['JC', '2D'], '9', 'H')).toBe(2);          // J でダイヤにして 2D
        expect(chainLength(['2C', '3D', '4C', '5D', '6C', '7D', 'JH', 'KS'], '9', 'H')).toBe(null); // 多いときは見ない
    });

    it('ヒント：次の人の手札が1枚で、出せないスートが分かっているなら、そのスートにする', () => {
        const view = viewFor([['JS', '2D', '3C'], ['KD'], ['4D', '5D', '6D']], '9H', { suit: 'H', lacks: [[], ['C'], []] });
        // 2D・3C は出せない（9H に対してハート・9 ではない）ので、Jだけが出せる
        const command = decide(view, createRandom(1), PROFILES.hint);
        expect(command).toMatchObject({ type: 'play', card: 'JS' });
        expect(command.suit).toBe('C');
    });

    it('つよい（試し打ち）：ほかの人の手札の中身と山札の並びで、手が変わらない', () => {
        const game = new Game(players(3, true), { seed: 4, rounds: 1 });
        for (let i = 0; i < 30 && !game.isOver(); i++) {
            const seat = cpuActors(game)[0];
            const before = chooseCpuCommand(game, seat, PROFILES.strong);
            const others = game.players.filter(p => p.id !== seat);
            const kept = [others.map(p => p.hand), game.drawPile];
            const pool = [...game.drawPile, ...others.flatMap(p => p.hand)].reverse();
            others.forEach(p => { p.hand = pool.splice(0, p.hand.length); });
            game.drawPile = pool;
            expect(chooseCpuCommand(game, seat, PROFILES.strong)).toEqual(before);
            others.forEach((p, k) => { p.hand = kept[0][k]; });
            game.drawPile = kept[1];
            runCpuStep(game, seat);
        }
    });

    it('CPU の1手は、記録の再現を変えない（ゲームの乱数を使わない）', () => {
        const game = new Game(players(3, true), { seed: 5, rounds: 3 });
        for (let i = 0; i < 60 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0]);
        const saved = game.persist();
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });
});

describe('ヒント', () => {
    it('強さの設定に左右されず、手札の点数の決め方で選ぶ。自分の番でなければ null', () => {
        const hard = new Game(players(3), { seed: 4, cpuLevel: 'strong' });
        const easy = new Game(players(3), { seed: 4, cpuLevel: 'easy' });
        expect(suggest(hard, hard.turn)).toEqual(suggest(easy, easy.turn));
        expect(suggest(hard, (hard.turn + 1) % 3)).toBe(null);
    });
});
