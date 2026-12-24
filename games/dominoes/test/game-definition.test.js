import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';

const random = () => 0.42;
const players = (count, cpu = []) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu.includes(i) }));

describe('ゲームの定義', () => {
    it('2〜4人で、CPU を入れられる', () => {
        expect(definition.minPlayers).toBe(2);
        expect(definition.maxPlayers).toBe(4);
        expect(definition.allowCpu).toBe(true);
    });

    it('部屋の設定：既定はふつう。古い強さの名前や知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', spinner: 'off', fives: 'off' });
        const current = definition.settings.defaults();
        expect(definition.settings.validate({ level: 'hard' }, current)).toEqual({ level: 'strong', spinner: 'off', fives: 'off' });
        expect(definition.settings.validate({ level: 'x' }, current)).toEqual({ level: 'normal', spinner: 'off', fives: 'off' });
    });

    it('設定どおりにゲームを作る', () => {
        const game = definition.create({ players: players(3), settings: { level: 'easy' }, random });
        expect(game.options).toMatchObject({ level: 'easy' });
        expect(game.players.every(p => p.hand.length === 7)).toBe(true);
        const plain = definition.create({ players: players(2), settings: definition.settings.defaults(), random });
        expect(plain.options).toMatchObject({ level: 'normal' });
    });

    it('保存して読み込むと、同じ局面になる。CPU に替わった席も残る', () => {
        const game = definition.create({ players: players(4, [2, 3]), settings: { level: 'normal' }, random });
        for (let i = 0; i < 6 && definition.cpu.needsStep(game); i++) definition.cpu.step(game);
        const ignore = () => { throw new Error('引き継がなかった'); };
        definition.onPlayerGone({ game, ignore }, { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(restored.players.map(p => p.isCPU)).toEqual([false, true, true, true]);
        expect(restored.table).toEqual(game.table);
        expect(restored.players.map(p => p.hand)).toEqual(game.players.map(p => p.hand));
        expect(restored.players.map(p => p.missing)).toEqual(game.players.map(p => p.missing));
        expect(restored.options).toEqual(game.options);
    });

    it('切断は待つ（CPU に替えない）', () => {
        const game = definition.create({ players: players(3), settings: definition.settings.defaults(), random });
        let ignored = false;
        definition.onPlayerGone({ game, ignore: () => { ignored = true; } }, { seat: 1, reason: 'disconnected' });
        expect(ignored).toBe(true);
        expect(game.players[1].isCPU).toBe(false);
    });

    it('全員が CPU なら、最後まで進む', () => {
        const game = definition.create({ players: players(4, [0, 1, 2, 3]), settings: definition.settings.defaults(), random });
        for (let i = 0; i < 200 && !definition.isOver(game); i++) {
            expect(definition.cpu.needsStep(game)).toBe(true);
            definition.cpu.step(game);
        }
        expect(definition.isOver(game)).toBe(true);
        expect(game.result.standings).toHaveLength(4);
        expect(game.result.reason).toMatch(/^(out|blocked)$/);
    });

    it('ビューにシードも、ほかの人の手札も入れない', () => {
        const game = definition.create({ players: players(4), settings: definition.settings.defaults(), random });
        for (const view of [definition.view(game, 0, {}), definition.spectatorView(game, {})]) {
            const text = JSON.stringify(view);
            expect(text).not.toContain('seed');
            expect(text).not.toContain('"hands"');
            expect(text).not.toContain('"level"');
        }
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
    });

    it('断る操作は reject する', () => {
        const game = definition.create({ players: players(4), settings: definition.settings.defaults(), random });
        const errors = [];
        const reject = (message) => { errors.push(message); };
        definition.actions.command({ game, seat: game.turn, message: { command: { type: 'play', tile: '00', side: 'R' } }, reject });
        definition.actions.command({ game, seat: game.turn, message: { command: { type: 'cheat' } }, reject });
        definition.actions.command({ game, seat: game.turn, message: {}, reject });
        expect(errors).toHaveLength(3);
        expect(game.commands).toHaveLength(0);
    });
});
