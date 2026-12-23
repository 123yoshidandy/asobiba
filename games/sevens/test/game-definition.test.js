import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { JOKER } from '../public/js/game.js';

const random = () => 0.42;
const players = (count, cpu = []) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu.includes(i) }));

describe('ゲームの定義', () => {
    it('3〜4人で、CPU を入れられる', () => {
        expect(definition.minPlayers).toBe(3);
        expect(definition.maxPlayers).toBe(4);
        expect(definition.allowCpu).toBe(true);
    });

    it('部屋の設定：既定はふつう・ジョーカーなし・トンネルなし。古い強さの名前や知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', joker: 'off', tunnel: 'off', passes: '3' });
        const current = definition.settings.defaults();
        expect(definition.settings.validate({ level: 'hard', joker: 'on' }, current)).toEqual({ level: 'strong', joker: 'on', tunnel: 'off', passes: '3' });
        expect(definition.settings.validate({ passes: 5 }, current).passes).toBe('5');
        expect(definition.settings.validate({ passes: '99' }, current).passes).toBe('3');
        expect(definition.settings.validate({ level: 'x', tunnel: 'yes' }, current)).toEqual({ level: 'normal', joker: 'off', tunnel: 'off', passes: '3' });
    });

    it('設定どおりにゲームを作る', () => {
        const game = definition.create({ players: players(3), settings: { level: 'easy', joker: 'on', tunnel: 'on' }, random });
        expect(game.options).toMatchObject({ joker: true, tunnel: true, level: 'easy' });
        expect(game.players.flatMap(p => p.hand)).toContain(JOKER);
        const plain = definition.create({ players: players(4), settings: definition.settings.defaults(), random });
        expect(plain.options).toMatchObject({ joker: false, tunnel: false, level: 'normal' });
    });

    it('保存して読み込むと、同じ局面になる。CPU に替わった席も残る', () => {
        const game = definition.create({ players: players(4, [2, 3]), settings: { level: 'normal', joker: 'on', tunnel: 'off' }, random });
        for (let i = 0; i < 30 && definition.cpu.needsStep(game); i++) definition.cpu.step(game);
        const ignore = () => { throw new Error('引き継がなかった'); };
        definition.onPlayerGone({ game, ignore }, { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(restored.players.map(p => p.isCPU)).toEqual([false, true, true, true]);
        expect(restored.table).toEqual(game.table);
        expect(restored.players.map(p => p.hand)).toEqual(game.players.map(p => p.hand));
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
        for (let i = 0; i < 2000 && !definition.isOver(game); i++) {
            expect(definition.cpu.needsStep(game)).toBe(true);
            definition.cpu.step(game);
        }
        expect(definition.isOver(game)).toBe(true);
        expect(game.result.standings).toHaveLength(4);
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
        definition.actions.command({ game, seat: game.turn, message: { command: { type: 'play', card: 'KS' } }, reject });
        definition.actions.command({ game, seat: game.turn, message: { command: { type: 'cheat' } }, reject });
        definition.actions.command({ game, seat: game.turn, message: {}, reject });
        expect(errors).toHaveLength(3);
        expect(game.commands).toHaveLength(0);
    });
});
