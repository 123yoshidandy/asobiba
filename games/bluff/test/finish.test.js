// 結果の画面の進め方と「結果まで進める」
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';
import { tooSoon, decidingText } from '../public/js/ui.js';
import { players, setDice, act } from './helpers.js';

const open = () => new LocalGameController({ players: players(3), options: { seed: 1 } });

// 席0が最初に宣言し、次の席が疑う。mine は人のダイス
function challenged(mine) {
    const controller = open();
    const game = controller.game;
    game.turn = 0;
    setDice(game, 0, mine);
    act(game, 0, { type: 'bid', qty: 20, face: 1 });
    act(game, game.turn, { type: 'challenge' });
    return controller;
}

describe('結果のあと', () => {
    afterEach(() => vi.useRealTimers());

    it('人が残っていれば、CPU が始める番でも、人が押すまで進まない', () => {
        vi.useFakeTimers();
        const controller = open();
        const game = controller.game;
        game.turn = 0;
        game.players.forEach((p, i) => setDice(game, i, [1, 1, 1, 1, 1]));
        act(game, 0, { type: 'bid', qty: 16, face: 1 });
        act(game, game.turn, { type: 'challenge' });
        expect(game.phase).toBe('reveal');
        expect(game.players[game.starter].isCPU).toBe(true);
        controller.scheduleCpu();
        vi.advanceTimersByTime(60_000);
        expect(game.phase).toBe('reveal');
        expect(controller.send({ type: 'next' })).toBe(true);
        expect(game.phase).toBe('bid');
        controller.stop();
    });

    it('脱落していない間は、まとめて進められない', () => {
        const controller = open();
        expect(controller.finish()).toBe(false);
        controller.stop();
    });

    it('脱落したら終局まで打てて、何度呼んでも1回だけ', () => {
        const controller = challenged([2]);
        expect(controller.game.players[0].dice.length).toBe(0);
        expect(controller.finish()).toBe(true);
        expect(controller.game.isOver()).toBe(true);
        const length = controller.game.commands.length;
        expect(controller.finish()).toBe(false);
        expect(controller.game.commands.length).toBe(length);
        controller.stop();
    });

    it('直後の指の操作だけを無視する', () => {
        expect(tooSoon(1, 100)).toBe(true);
        expect(tooSoon(0, 100)).toBe(false);
        expect(tooSoon(1, 700)).toBe(false);
    });
});

describe('結果の窓の決め手', () => {
    it('最後に疑った人・宣言・数・失った数が分かる', () => {
        const controller = challenged([2, 2, 2, 2, 2]);
        const view = controller.getView();
        const text = decidingText(view);
        expect(text).toContain(view.players[view.reveal.challenger].name);
        expect(text).toContain(`${view.reveal.count}個`);
        controller.stop();
        expect(decidingText({ reveal: null })).toBe('');
    });
});
