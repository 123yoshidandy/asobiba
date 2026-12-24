import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import Game from '../public/js/game.js';
import { suggest, runCpuStep, PROFILES } from '../public/js/cpu-player.js';

const players = [{ name: 'あお' }, { name: 'あか', isCPU: true }];

describe('ゲームの定義', () => {
    it('人数と設定：1人ではオンラインにしない（2〜4人）。強さは3段階に読み替える', () => {
        expect(definition.minPlayers).toBe(2);
        expect(definition.maxPlayers).toBe(4);
        expect(definition.settings.defaults()).toEqual({ level: 'normal', mode: 'standard' });
        const v = definition.settings.validate;
        expect(v({ level: 'strong' }, { level: 'normal' })).toEqual({ level: 'strong', mode: 'standard' });
        expect(v({ level: 'hard' }, { level: 'normal' })).toEqual({ level: 'strong', mode: 'standard' });
        expect(v({ level: '???' }, { level: 'easy' })).toEqual({ level: 'normal', mode: 'standard' });
        expect(v({}, { level: 'easy' })).toEqual({ level: 'easy', mode: 'standard' });
        expect(v({ mode: 'pattern' }, { level: 'easy' })).toEqual({ level: 'easy', mode: 'pattern' });
    });

    it('保存と復元で、同じゲームに戻る（CPU の強さも）', () => {
        const random = () => 0.5;
        const game = definition.create({ players, random, settings: { level: 'strong' } });
        for (let i = 0; i < 12 && !game.isOver(); i++) {
            game.applyCommand(game.current, suggest(game, game.current));
        }
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        const restored = definition.restore(saved);
        expect(restored.level).toBe('strong');
        expect(restored.persist()).toEqual(game.persist());
        expect(restored.standing).toBe(game.standing);
        expect(restored.current).toBe(game.current);
    });

    it('ビューにシードも記録も入らず、投げた結果の出来事は入る', () => {
        const game = new Game(players, { seed: 7 });
        game.applyCommand(0, { type: 'throw', x: 0, angle: 0, power: 0.6, hook: 0 });
        const view = definition.view(game, 1);
        const text = JSON.stringify(view);
        expect(text).not.toContain('"seed"');
        expect(text).not.toContain('commands');
        expect(view.events[0]).toMatchObject({ type: 'throw', seat: 0, frame: 0, roll: 0 });
    });

    it('操作は、決まった種類だけを受け付け、断るときは状態を変えない', () => {
        const rejected = [];
        const game = new Game(players, { seed: 3 });
        const before = JSON.stringify(game.persist());
        const call = (seat, command) => definition.actions.command({ game, seat, message: { command }, reject: (m) => rejected.push(m) });
        call(0, { type: 'cheat' });
        call(0, null);
        call(1, { type: 'throw' });                  // 自分の番でない
        call(0, { type: 'throw', x: 'a' });          // 数でない
        expect(rejected.length).toBe(4);
        expect(JSON.stringify(game.persist())).toBe(before);
    });

    it('CPU の番を進められ、抜けた席は CPU が引き継ぐ', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { seed: 2 });
        game.level = 'normal';
        game.applyCommand(0, suggest(game, 0));
        expect(game.current).toBe(1);
        expect(definition.cpu.needsStep(game)).toBe(false);
        const ctx = { game, ignore: () => 'ignored' };
        definition.onPlayerGone(ctx, { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
        expect(definition.cpu.needsStep(game)).toBe(true);
        const before = definition.cpu.progress(game);
        expect(definition.cpu.step(game)).toBe(true);
        expect(definition.cpu.progress(game)).toBe(before + 1);
        expect(definition.onPlayerGone({ game, ignore: () => 'ignored' }, { seat: 0, reason: 'disconnect' })).toBe('ignored');
    });

    it('勝者は、得点がいちばん高い席', () => {
        const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 9 });
        for (let i = 0; i < 500 && !game.isOver(); i++) runCpuStep(game, PROFILES.normal);
        expect(game.isOver()).toBe(true);
        const totals = game.state.result.totals;
        expect(game.winners).toEqual(totals.flatMap((t, s) => (t === Math.max(...totals) ? [s] : [])));
    });
});
