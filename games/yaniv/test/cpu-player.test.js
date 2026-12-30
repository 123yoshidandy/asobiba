import { describe, it, expect } from 'vitest';
import Game, { handPoints, groupShape } from '../public/js/game.js';
import { PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, runCpuStep, suggest } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { P, chooseStrongCommand } from '../public/js/strong-player.js';
import { createRandom } from '../public/js/random.js';
import { makeGame, setup, snapshot } from './helpers.js';

// 長い対局は、つよいの試し打ちを減らして確かめる（テスト1件を手元で数秒に収める）
function withFewPlayouts(run) {
    const budget = P.budget;
    P.budget = budget.map(n => n / 5);
    try {
        run();
    } finally {
        P.budget = budget;
    }
}

describe('CPU', () => {
    it('どの強さも、2〜5人の全員 CPU で最後まで進む（止まらない）', () => {
        withFewPlayouts(() => {
            for (const level of ['easy', 'normal', 'strong', 'random']) {
                for (const count of [2, 3, 5]) {
                    const games = level === 'strong' ? 1 : 3; // つよいは試し打ちをするので、局数を減らす
                    const result = runMatches({ games, profiles: Array(count).fill(level), target: 50 });
                    expect(result.stuck, `${level} ${count}人`).toBe(0);
                }
            }
        });
    });

    it('選ぶのは見えている情報だけ：相手の手札と山札を入れ替えても、同じ手を選ぶ', () => {
        const make = () => new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }, { name: 'c', isCPU: true }], { seed: 7 });
        const a = make();
        const b = make();
        // 席1の手札と山札の先頭を入れ替える（席0が見えない所だけ）
        [b.players[1].hand, b.stock] = [b.stock.slice(0, 5), [...b.stock.slice(5), ...b.players[1].hand]];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
        // 捨てたあとの引く段階も
        const move = chooseCpuCommand(a, 0, PROFILES.normal);
        a.applyCommand(0, move);
        b.applyCommand(0, move);
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
    });

    it('選ぶだけでは状態を変えない', () => {
        const game = makeGame(4, { count: 3 });
        const before = snapshot(game);
        for (const profile of Object.values(PROFILES)) chooseCpuCommand(game, 0, profile);
        suggest(game, 0);
        expect(snapshot(game)).toBe(before);
    });

    it('ふつう・つよい：手札が低ければ、ヤニブする。やさしいは、しないこともある', () => {
        const game = makeGame(3);
        setup(game, { hands: [['AS', '2S', 'X1', 'AD', 'AC'], ['9S', '9H', '9D', 'KS', 'KH']] });
        expect(chooseCpuCommand(game, 0, PROFILES.normal)).toEqual({ type: 'yaniv' });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'yaniv' });
        const easyTypes = new Set();
        for (let seed = 1; seed < 40; seed++) {
            const g = makeGame(seed);
            setup(g, { hands: [['AS', '2S', 'X1', 'AD', 'AC'], ['9S', '9H', '9D', 'KS', 'KH']] });
            easyTypes.add(chooseCpuCommand(g, 0, PROFILES.easy).type);
        }
        expect(easyTypes.has('yaniv')).toBe(true);
        expect(easyTypes.has('discard')).toBe(true);
    });

    it('つよい：アサフされそうなら、7点でもヤニブしない（ふつうは宣言する）', () => {
        const game = makeGame(3);
        // 席1は、手札3枚のすべてを、捨て札から引いたと分かる（A・2・ジョーカー＝3点）。7点の席0は、アサフされる
        setup(game, { hands: [['AS', '2S', '2C', 'AD', 'AC'], ['9S', '9H', 'KD']] });
        game.players[1].hand = ['AH', '2H', 'X2'];
        game.known[1] = ['AH', '2H', 'X2'];
        expect(chooseCpuCommand(game, 0, PROFILES.normal)).toEqual({ type: 'yaniv' });
        expect(chooseCpuCommand(game, 0, PROFILES.strong).type).toBe('discard');
    });

    it('点の高い札から捨てる（ふつう・つよい）。まとめて捨てられるなら、まとめて捨てる', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3S', 'KC', '9H', '2D', 'AS'], ['2S', '3H', '9D', '4C', '5H']], pile: [['AD']] });
        for (const profile of [PROFILES.normal, PROFILES.strong]) {
            const command = chooseCpuCommand(game, 0, profile);
            expect(command).toEqual({ type: 'discard', cards: ['KC'] });
        }
        setup(game, { hands: [['KS', 'KC', '9H', '2D', 'AS'], ['2S', '3H', '9D', '4C', '5H']], pile: [['AD']] });
        const pair = chooseCpuCommand(game, 0, PROFILES.strong);
        expect(pair.type).toBe('discard');
        expect([...pair.cards].sort()).toEqual(['KC', 'KS']);
    });

    it('捨て札の端が低い札なら引く。高い札なら山札から引く（ふつう・つよい）', () => {
        const game = makeGame(3);
        setup(game, { phase: 'draw', hands: [['KS', '9H', 'QD'], ['2S', '3H', '9D', '4C', '5H']], pile: [['2C'], ['AD', '2D', '3D'], ['5S']] });
        // 引ける組は、ひとつ前の組（AD 2D 3D）。端の AD は1点
        for (const profile of [PROFILES.normal, PROFILES.strong]) {
            expect(chooseCpuCommand(game, 0, profile)).toEqual({ type: 'draw', from: 'discard', card: 'AD' });
        }
        game.pile[1].cards = ['8D', '8C'];
        for (const profile of [PROFILES.normal, PROFILES.strong]) {
            expect(chooseCpuCommand(game, 0, profile)).toEqual({ type: 'draw', from: 'stock' });
        }
    });

    it('決めた手が断られても、前に進む（必ず合法な手を打つ）', () => {
        for (const profile of Object.values(PROFILES)) {
            const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }, { name: 'c', isCPU: true }], { seed: 9 });
            for (let i = 0; i < 12; i++) expect(runCpuStep(game, game.turn, profile)).toBe(true);
        }
        const game = makeGame(2);
        expect(runCpuStep(game, 1, PROFILES.normal)).toBe(false); // 番でない人は動かさない
    });

    it('強さの3段階：古い名前を読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('?')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
    });

    it('強さの順（やさしい < ふつう < つよい）が、決まった少ない試合で出る', () => {
        const e = runMatches({ games: 24, profiles: ['normal', 'easy'], target: 50 });
        expect(e.stuck).toBe(0);
        expect(e.wins[0]).toBeGreaterThan(e.wins[1]);
        withFewPlayouts(() => {
            const s = runMatches({ games: 12, profiles: ['strong', 'normal'], target: 50 });
            expect(s.stuck).toBe(0);
            expect(s.wins[0]).toBeGreaterThan(s.wins[1]);
        });
    });

    it('つよい：でたらめに打った途中の局面（引く前に引き継いだときも）で、必ず通る手を返す', () => {
        const game = makeGame(5, { count: 3, target: 50 });
        for (let i = 0; i < 60 && !game.isOver(); i++) {
            const seat = game.turn;
            const copy = Game.replay(game.players, game.options, game.commands);
            const command = chooseCpuCommand(copy, seat, PROFILES.strong);
            expect(copy.applyCommand(seat, command), copy.lastError).toBe(true);
            expect(runCpuStep(game, seat, PROFILES.random)).toBe(true);
        }
    });

    it('つよい：ラウンドが長引いたら、山札から引く（同じ捨て札の取り合いが終わらなくなるのを防ぐ）', () => {
        const game = makeGame(5, { count: 2 });
        runCpuStep(game, game.turn, PROFILES.normal);
        expect(game.phase).toBe('draw');
        const view = createGameView(game, game.turn);
        // 直前に捨てられたのがジョーカーなら、ふだんはそれを拾う
        view.pickable = ['X1'];
        view.pileCards = ['X1', ...view.top];
        expect(chooseStrongCommand(view, createRandom(1))).toEqual({ type: 'draw', from: 'discard', card: 'X1' });
        view.players[view.you].thrown = Array(P.stale).fill('KS');
        expect(chooseStrongCommand(view, createRandom(1))).toEqual({ type: 'draw', from: 'stock' });
    });

    it('ビューから、相手の手札と山札の中身は漏れない', () => {
        const game = makeGame(4, { count: 3 });
        const view = createGameView(game, 0);
        expect(JSON.stringify(view)).not.toContain('"stock"');
        expect(view.stockCount).toBe(game.stock.length);
        expect(view.hand).toEqual(game.players[0].hand);
        expect(view.players[1].count).toBe(5);
        expect(JSON.stringify(view)).not.toContain(game.players[1].hand.join('","'));
        expect(view.hand.length).toBe(handPoints(view.hand) >= 0 ? 5 : 0);
    });

    it('どの強さが捨てる形も、合法（groupShape を通る）', () => {
        for (const profile of Object.values(PROFILES)) {
            const game = makeGame(11, { count: 4 });
            for (let i = 0; i < 80 && !game.isOver(); i++) {
                const command = chooseCpuCommand(game, game.turn, profile);
                if (command.type === 'discard') expect(groupShape(command.cards)).not.toBe(null);
                expect(game.applyCommand(game.turn, command), game.lastError).toBe(true);
            }
        }
    });
});
