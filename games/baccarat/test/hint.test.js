import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { suggest, suggestFromView, runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { betEdges, bestSide, percentText } from '../public/js/odds.js';
import { makeGame } from './helpers.js';

describe('ヒント（各賭けの期待値）', () => {
    it('いま操作できる席に、受け付けられる手を返す。状態は変えない', () => {
        const game = makeGame(31, { rounds: 10 }, 3);
        for (let i = 0; i < 60 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = JSON.stringify(game.persist());
            const command = suggest(game, seat);
            expect(JSON.stringify(game.persist())).toBe(before);
            expect(command).not.toBe(null);
            expect(game.applyCommand(seat, command)).toBe(true);
        }
    });

    it('操作できない席・終わったゲーム・観戦者には返さない', () => {
        const game = makeGame(32, {}, 2);
        game.applyCommand(0, { type: 'bet', bets: { player: 50 } });
        expect(suggest(game, 0)).toBe(null);
        expect(suggestFromView(createGameView(game, null))).toBe(null);
        game.players.forEach(p => { p.isCPU = true; });
        while (!game.isOver()) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        expect(suggest(game, 0)).toBe(null);
    });

    it('ビューだけから同じ手を返す（オンライン対戦でも使える）', () => {
        const game = makeGame(33, {}, 2);
        const seat = game.actors()[0];
        expect(suggestFromView(createGameView(game, seat))).toEqual(suggest(game, seat));
    });

    it('期待値がいちばん高い賭け先に、手持ちの5%ほどをおすすめする', () => {
        const game = makeGame(34, {}, 1);
        expect(suggest(game, 0)).toEqual({ type: 'bet', bets: { player: 0, banker: 50, tie: 0, playerPair: 0, bankerPair: 0 } });
        const none = makeGame(34, { commission: 'none' }, 1);
        expect(suggest(none, 0).bets.player).toBe(50);     // ノーコミッションでは、プレイヤーのほうが損が少ない
        const poor = makeGame(34, { startChips: 30 }, 1);
        expect(suggest(poor, 0).bets.banker).toBe(10);
    });

    it('選んだ強さに左右されない', () => {
        const a = makeGame(35, { level: 'easy' }, 1);
        const b = makeGame(35, { level: 'strong' }, 1);
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });
});

describe('賭け先ごとの期待値', () => {
    it('8デッキの期待値は、知られた値（バンカー −1.06%・プレイヤー −1.24%・タイ −14.36%・ペア −10.36%）', () => {
        const e = betEdges({ decks: 8, commission: 'normal' });
        expect(percentText(e.banker)).toBe('−1.06%');
        expect(percentText(e.player)).toBe('−1.24%');
        expect(percentText(e.tie)).toBe('−14.36%');
        expect(percentText(e.playerPair)).toBe('−10.36%');
        expect(e.bankerPair).toBe(e.playerPair);
    });

    it('ノーコミッションでは、バンカーの期待値が下がり、プレイヤーが上になる', () => {
        const e = betEdges({ decks: 8, commission: 'none' });
        expect(percentText(e.banker)).toBe('−1.46%');
        expect(bestSide({ decks: 8, commission: 'none' })).toBe('player');
        expect(bestSide({ decks: 8, commission: 'normal' })).toBe('banker');
    });

    it('どの賭け先も、期待値は負（長い目では、必ず少し損をする）', () => {
        for (const decks of [1, 6, 8]) {
            for (const commission of ['normal', 'none']) {
                Object.values(betEdges({ decks, commission })).forEach(edge => expect(edge).toBeLessThan(0));
            }
        }
    });
});
