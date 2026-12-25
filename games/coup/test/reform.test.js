import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { players, setHand, allowAll, totalCards, snapshot } from './helpers.js';

const newReform = (n = 4) => new Game(players(n), { seed: 1, startPlayer: 0, reformation: true });
const act = (game, action, target) => game.applyCommand(game.current, target === undefined ? { type: 'action', action } : { type: 'action', action, target });

describe('改革派の拡張', () => {
    it('席の順に交互の派閥になり、拡張なしの対局には項目が増えない', () => {
        expect(newReform().players.map(p => p.faction)).toEqual([0, 1, 0, 1]);
        const plain = new Game(players(3), { seed: 1, startPlayer: 0 });
        expect(plain.options).toEqual({ seed: 1, startPlayer: 0 });
        expect(createGameView(plain, 0).reserve).toBeUndefined();
        expect(plain.legalActions(0)).not.toContain('convert');
        expect(act(plain, 'convert', 0)).toBe(false);
    });

    it('同じ派閥は狙えず、援助もブロックできない', () => {
        const game = newReform();
        game.players[0].coins = 7;
        expect(game.targets(0, 'coup')).toEqual([1, 3]);
        expect(act(game, 'coup', 2)).toBe(false);
        act(game, 'foreignAid');
        expect(game.waiting).toEqual([1, 3]);
    });

    it('全員が同じ派閥なら、制限がなくなる', () => {
        const game = newReform();
        game.players.forEach(p => { p.faction = 0; });
        expect(game.targets(0, 'coup')).toEqual([1, 2, 3]);
    });

    it('改宗のコインは国庫に入る', () => {
        const game = newReform();
        game.players[0].coins = 2;
        expect(act(game, 'convert', 1)).toBe(true);
        expect(game.players[1].faction).toBe(0);
        expect(game.players[0].coins).toBe(0);
        expect(game.reserve).toBe(2);
    });

    it('横領：公爵があればチャレンジで1枚失い、国庫は残る', () => {
        const game = newReform();
        game.reserve = 4;
        setHand(game, 0, ['duke', 'captain']);
        act(game, 'embezzle');
        game.applyCommand(1, { type: 'challenge' });
        expect(game.loser).toBe(0);
        game.applyCommand(0, { type: 'lose', role: 'captain' });
        expect(game.reserve).toBe(4);
        expect(totalCards(game)).toBe(15);
    });

    it('横領：公爵がなければ引き直して国庫を取り、引いた札はほかの人に見せない', () => {
        const game = newReform();
        game.reserve = 4;
        setHand(game, 0, ['assassin', 'captain']);
        act(game, 'embezzle');
        game.applyCommand(1, { type: 'challenge' });
        game.applyCommand(1, { type: 'lose', role: game.players[1].hand[0] });
        expect(game.reserve).toBe(0);
        expect(game.players[0].coins).toBe(6);
        expect(totalCards(game)).toBe(15);
        expect(createGameView(game, 1).events.find(e => e.type === 'redraw').cards).toBeUndefined();
        expect(createGameView(game, null).events.find(e => e.type === 'redraw').cards).toBeUndefined();
    });

    it('横領を全員が通せば、国庫を取る', () => {
        const game = newReform();
        game.reserve = 3;
        act(game, 'embezzle');
        allowAll(game);
        expect(game.players[0].coins).toBe(5);
        expect(game.reserve).toBe(0);
    });

    it('CPU どうしの対局が、どの人数・強さでも終わり、記録から再現できる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            for (let n = 2; n <= 6; n++) {
                const game = new Game(players(n, true).map(p => ({ ...p, cpuLevel: level })), { seed: n * 7, reformation: true });
                let steps = 0;
                while (!game.isOver() && steps++ < 3000) expect(runCpuStep(game)).toBeTruthy();
                expect(game.isOver()).toBe(true);
                expect(snapshot(Game.replay(game.persist().players, game.options, game.commands))).toBe(snapshot(game));
            }
        }
    });

    it('部屋の設定で選ぶ。設定がない部屋は拡張なし', () => {
        const seats = [{ name: 'A' }, { name: 'B' }];
        const random = () => 0.5;
        expect(definition.create({ players: seats, settings: { level: 'normal' }, random }).reformation).toBe(false);
        expect(definition.create({ players: seats, settings: { reform: 'on' }, random }).reformation).toBe(true);
        expect(definition.settings.validate({ reform: 'x' }, {}).reform).toBe('off');
        expect(definition.settings.validate({ level: 'strong' }, { reform: 'on' }).reform).toBe('on');
    });
});
