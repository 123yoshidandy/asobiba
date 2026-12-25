import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { runCpuStep, cpuActors } from '../public/js/cpu-player.js';

const random = () => 0.42;
const players = (count, cpu = []) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu.includes(i) }));

describe('ゲームの定義', () => {
    it('2〜5人で、CPU を入れられる', () => {
        expect(definition.minPlayers).toBe(2);
        expect(definition.maxPlayers).toBe(5);
        expect(definition.allowCpu).toBe(true);
    });

    it('部屋の設定：既定はふつう・10回。古い強さの名前や知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', hands: '10', wild: 'none', lowball: 'off' });
        const current = definition.settings.defaults();
        expect(definition.settings.validate({ level: 'hard', hands: '30' }, current)).toEqual({ level: 'strong', hands: '30', wild: 'none', lowball: 'off' });
        expect(definition.settings.validate({ wild: 'deuces' }, current).wild).toBe('deuces');
        expect(definition.settings.validate({ wild: 'x' }, current).wild).toBe('none');
        expect(definition.settings.validate({ level: 'x', hands: '7' }, current)).toEqual({ level: 'normal', hands: '10', wild: 'none', lowball: 'off' });
        expect(definition.settings.validate({ hands: 20 }, current)).toEqual({ level: 'normal', hands: '20', wild: 'none', lowball: 'off' });
    });

    it('設定どおりにゲームを作る', () => {
        const game = definition.create({ players: players(3), settings: { level: 'easy', hands: '20' }, random });
        expect(game.options).toMatchObject({ hands: 20, level: 'easy' });
        const plain = definition.create({ players: players(5), settings: definition.settings.defaults(), random });
        expect(plain.options).toMatchObject({ hands: 10, level: 'normal' });
        expect(plain.players).toHaveLength(5);
    });

    it('保存して読み込むと、同じ局面になる。CPU に替わった席も残る', () => {
        const game = definition.create({ players: players(4, [2, 3]), settings: { level: 'normal', hands: '10' }, random });
        for (let i = 0; i < 30 && definition.cpu.needsStep(game); i++) definition.cpu.step(game);
        const ignore = () => { throw new Error('引き継がなかった'); };
        definition.onPlayerGone({ game, ignore }, { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(restored.players.map(p => p.isCPU)).toEqual([false, true, true, true]);
        expect(restored.players.map(p => p.chips)).toEqual(game.players.map(p => p.chips));
        expect(restored.players.map(p => p.hand)).toEqual(game.players.map(p => p.hand));
        expect(restored.deck).toEqual(game.deck);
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
        for (let i = 0; i < 5000 && !definition.isOver(game); i++) {
            expect(definition.cpu.needsStep(game)).toBe(true);
            definition.cpu.step(game);
        }
        expect(definition.isOver(game)).toBe(true);
        expect(game.result.standings).toHaveLength(4);
    });

    it('ビューに、シードも、山札も、ほかの人の手札も入れない', () => {
        const game = definition.create({ players: players(4), settings: definition.settings.defaults(), random });
        for (const view of [definition.view(game, 0, {}), definition.spectatorView(game, {})]) {
            const text = JSON.stringify(view);
            expect(text).not.toContain('seed');
            expect(text).not.toContain('"hands"');
            expect(text).not.toContain('"deck"');
            expect(text).not.toContain('"level"');
        }
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
        const mine = definition.view(game, 2, {});
        const text = JSON.stringify(mine);
        game.players[0].hand.filter(c => !mine.hand.includes(c)).forEach(card => expect(text).not.toContain(`"${card}"`));
    });

    it('断る操作は reject する', () => {
        const game = definition.create({ players: players(4), settings: definition.settings.defaults(), random });
        const errors = [];
        const reject = (message) => { errors.push(message); };
        definition.actions.command({ game, seat: game.turn, message: { command: { type: 'call' } }, reject });
        definition.actions.command({ game, seat: game.turn, message: { command: { type: 'cheat' } }, reject });
        definition.actions.command({ game, seat: game.turn, message: {}, reject });
        expect(errors).toHaveLength(3);
        expect(game.commands).toHaveLength(0);
    });
});

describe('送る出来事', () => {
    it('since がないときは全部、対戦の途中は新しい16件だけを送る', () => {
        const players = Array.from({ length: 4 }, (_, i) => ({ name: `p${i}`, isCPU: true }));
        const game = definition.create({ players, settings: definition.settings.defaults(), random: () => 0.3, now: 0 });
        for (let i = 0; i < 200 && game.events.length < 30 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0]);
        const all = definition.view(game, 0, { since: null }).events;
        expect(all.length).toBeGreaterThanOrEqual(30);
        expect(definition.view(game, 0, { since: game.logTotal }).events).toEqual(all.slice(-16));
        expect(definition.spectatorView(game, { since: game.logTotal }).events).toHaveLength(16);
    });
});
