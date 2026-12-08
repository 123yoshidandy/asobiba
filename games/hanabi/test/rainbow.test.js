import { describe, it, expect } from 'vitest';
import Game, { COPIES, RAINBOW, colorsAfterClue, touches } from '../public/js/game.js';
import { chooseCommand, isCpuTurn, simulateClue, ownCardInfo } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import LocalGameController from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { PLAYERS, legalCommands, playRandom, setCard, snapshot } from './helpers.js';

const rainbowGame = (n = 2, seed = 1) => new Game(PLAYERS(n), { seed, variant: 'rainbow' });
const CPUS = n => Array.from({ length: n }, (_, i) => ({ name: `C${i + 1}`, isCPU: true }));

describe('虹色（6色目）のルール', () => {
    it('標準が既定で、知らないバリアントは断る。標準は従来どおり50枚・25点満点', () => {
        const standard = new Game(PLAYERS(2), { seed: 1 });
        expect(standard.variant).toBe('standard');
        expect(standard.cards.length + standard.deck.length).toBe(50);
        expect(standard.fireworks).toHaveLength(5);
        expect(standard.maxScore).toBe(25);
        expect(() => new Game(PLAYERS(2), { seed: 1, variant: 'purple' })).toThrow();
    });

    it('虹色は60枚（虹色も 1が3枚・2〜4が2枚・5が1枚）、花火は6本、満点は30点', () => {
        const game = rainbowGame();
        const all = [...game.cards, ...game.deck];
        expect(all).toHaveLength(60);
        for (const rank of [1, 2, 3, 4, 5]) {
            expect(all.filter(c => c.color === RAINBOW && c.rank === rank)).toHaveLength(COPIES[rank]);
        }
        expect(game.fireworks).toHaveLength(6);
        expect(game.maxScore).toBe(30);
    });

    it('色のヒントは、その色の札と虹色の札を指す。数字のヒントは虹色も数字だけで決まる', () => {
        expect(touches({ color: RAINBOW, rank: 3 }, 'color', 2)).toBe(true);
        expect(touches({ color: 1, rank: 3 }, 'color', 2)).toBe(false);
        expect(touches({ color: RAINBOW, rank: 3 }, 'rank', 3)).toBe(true);
        expect(touches({ color: RAINBOW, rank: 3 }, 'rank', 4)).toBe(false);
        const game = rainbowGame();
        const target = 1 - game.current;
        const [a, b, c] = game.hands[target];
        setCard(game, a, 0, 1);
        setCard(game, b, RAINBOW, 2);
        setCard(game, c, 3, 3);
        expect(game.clueTouches(target, 'color', 0)).toEqual(expect.arrayContaining([a, b]));
        expect(game.clueTouches(target, 'color', 0)).not.toContain(c);
        expect(game.clueTouches(target, 'color', 3)).toEqual(expect.arrayContaining([b, c]));
    });

    it('虹色だけのヒント（色番号5）は出せない', () => {
        const game = rainbowGame();
        const seat = game.current;
        expect(game.applyCommand(seat, { type: 'clue', target: 1 - seat, kind: 'color', value: 5 })).toBe(false);
        expect(game.commands).toHaveLength(0);
    });

    it('ヒントで分かること：指された札は「その色か虹色」、指されない札は「その色でも虹色でもない」。2色で指された札は虹色', () => {
        const game = rainbowGame();
        const seat = game.current;
        const target = 1 - seat;
        const [a, b, c] = game.hands[target];
        setCard(game, a, 0, 1);
        setCard(game, b, RAINBOW, 2);
        setCard(game, c, 3, 3);
        expect(game.applyCommand(seat, { type: 'clue', target, kind: 'color', value: 0 })).toBe(true);
        const bits = order => game.knowledge[order].colors;
        expect(bits(a)).toBe((1 << 0) | (1 << RAINBOW));
        expect(bits(b)).toBe((1 << 0) | (1 << RAINBOW));
        expect(bits(c) & ((1 << 0) | (1 << RAINBOW))).toBe(0);
        expect(game.applyCommand(target, { type: 'clue', target: seat, kind: 'rank', value: game.cards[game.hands[seat][0]].rank })).toBe(true);
        expect(game.applyCommand(seat, { type: 'clue', target, kind: 'color', value: 3 })).toBe(true);
        expect(bits(b)).toBe(1 << RAINBOW); // 赤と青の両方で指された札は虹色
        expect(bits(a)).toBe(1 << 0);       // 青で指されなかった札は虹色ではない
        expect(colorsAfterClue(0b111111, 2, true)).toBe((1 << 2) | (1 << RAINBOW));
    });

    it('虹色も 1→5 の順に出せて、30点で終わる（ほかの色と同じ）', () => {
        const game = rainbowGame();
        game.fireworks = [5, 5, 5, 5, 5, 4];
        const seat = game.current;
        setCard(game, game.hands[seat][0], RAINBOW, 5);
        expect(game.applyCommand(seat, { type: 'play', order: game.hands[seat][0] })).toBe(true);
        expect(game.score).toBe(30);
        expect(game.isOver).toBe(true);
        expect(game.endReason).toBe('perfect');
    });

    it('25点では終わらない（標準は25点で終わる）', () => {
        const game = rainbowGame();
        game.fireworks = [5, 5, 5, 5, 4, 0];
        const seat = game.current;
        setCard(game, game.hands[seat][0], 4, 5);
        game.applyCommand(seat, { type: 'play', order: game.hands[seat][0] });
        expect(game.score).toBe(25);
        expect(game.isOver).toBe(false);
        const standard = new Game(PLAYERS(2), { seed: 1 });
        standard.fireworks = [5, 5, 5, 5, 4];
        const s = standard.current;
        setCard(standard, standard.hands[s][0], 4, 5);
        standard.applyCommand(s, { type: 'play', order: standard.hands[s][0] });
        expect(standard.isOver).toBe(true);
    });

    it('ランダムな試合が最後まで進み、記録から同じ状態に戻る', () => {
        for (let seed = 1; seed <= 10; seed++) {
            const game = rainbowGame(3, seed);
            playRandom(game, seed * 13);
            const replayed = Game.replay(PLAYERS(3), { seed: game.seed, variant: 'rainbow' }, game.commands);
            expect(snapshot(replayed)).toBe(snapshot(game));
        }
    });

    it('ビューにバリアントと色の数が入り、自分の札の中身は入らない', () => {
        const view = createGameView(rainbowGame(), 0);
        expect(view.variant).toBe('rainbow');
        expect(view.colorCount).toBe(6);
        expect(view.maxScore).toBe(30);
        expect(view.fireworks).toHaveLength(6);
        expect(view.players[0].hand.every(card => card.color === null)).toBe(true);
        expect(createGameView(new Game(PLAYERS(2), { seed: 1 }), 0).variant).toBe('standard');
    });
});

describe('虹色：CPU', () => {
    it.each([2, 3, 4, 5])('%i人：CPU だけの試合が最後まで進み、ヒントを読み違えず、記録から再現できる', (n) => {
        let misread = 0;
        let scoreSum = 0;
        for (let seed = 1; seed <= 15; seed++) {
            const game = new Game(CPUS(n), { seed: seed * 17, variant: 'rainbow' });
            let steps = 0;
            while (isCpuTurn(game)) {
                const command = chooseCommand(game);
                if (command.type === 'clue') {
                    expect(command.kind === 'color' ? command.value < 5 : true).toBe(true);
                    const sim = simulateClue(game, game.current, command.target, command.kind, command.value);
                    const focus = game.cards[sim.focus];
                    if (sim.reading === 'play' && game.fireworks[focus.color] !== focus.rank - 1) misread++;
                }
                expect(game.applyCommand(game.current, command), game.lastError).toBe(true);
                expect(++steps).toBeLessThan(400);
            }
            expect(game.isOver).toBe(true);
            scoreSum += game.score;
            expect(snapshot(Game.replay(CPUS(n), { seed: game.seed, variant: 'rainbow' }, game.commands))).toBe(snapshot(game));
        }
        expect(misread).toBe(0);
        expect(scoreSum / 15).toBeGreaterThan(8); // まともに打てている（0点続きではない）
    });

    it('自分の札を、虹色を含む候補で考える（赤のヒントで指された札の候補は赤か虹色）', () => {
        const game = new Game([{ name: '人', isCPU: false }, { name: 'C', isCPU: true }], { seed: 6, variant: 'rainbow' });
        game.current = 0;
        const hand = game.hands[1];
        setCard(game, hand[0], RAINBOW, 1);
        setCard(game, hand[1], 3, 2);
        expect(game.applyCommand(0, { type: 'clue', target: 1, kind: 'color', value: 0 })).toBe(true);
        const info = ownCardInfo(game, 1);
        const first = info.find(c => c.order === hand[0]);
        expect(new Set(first.poss.map(p => p.color))).toEqual(new Set([0, RAINBOW]));
        const second = info.find(c => c.order === hand[1]);
        expect(second.poss.some(p => p.color === 0 || p.color === RAINBOW)).toBe(false);
    });
});

describe('虹色：保存・オンラインの設定', () => {
    it('ローカルの保存に載り、続きから同じ状態で再開できる。古い保存（バリアントなし）は標準', () => {
        const store = new Map();
        globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: key => store.delete(key) };
        const controller = new LocalGameController({ players: PLAYERS(2), seed: 9, variant: 'rainbow' });
        controller.game.current = controller.humanSeat;
        expect(controller.game.variant).toBe('rainbow');
        const old = new LocalGameController({ players: PLAYERS(2), seed: 9 });
        expect(old.game.variant).toBe('standard');
        expect(old.setup.variant).toBe('standard');
        controller.stop();
        old.stop();
        delete globalThis.localStorage;
    });

    it('サーバーの設定：既定は標準。虹色を選べる。知らない値は無視し、保存・再現で引き継ぐ', () => {
        const { settings } = definition;
        expect(settings.defaults()).toEqual({ variant: 'standard' });
        expect(settings.validate({ variant: 'rainbow' }, settings.defaults())).toEqual({ variant: 'rainbow' });
        expect(settings.validate({ variant: 'x' }, { variant: 'rainbow' })).toEqual({ variant: 'rainbow' });
        expect(settings.validate({}, { variant: 'rainbow' })).toEqual({ variant: 'rainbow' });
        const players = [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }];
        const game = definition.create({ players, settings: { variant: 'rainbow' }, random: createRandom(5) });
        expect(game.variant).toBe('rainbow');
        expect(definition.create({ players, random: createRandom(5) }).variant).toBe('standard');
        const seat = game.current;
        game.applyCommand(seat, { type: 'discard', order: game.hands[seat][0] });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(saved.variant).toBe('rainbow');
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
        // 古い保存（variant なし）は標準として再現できる
        const standard = definition.create({ players, random: createRandom(5) });
        const legacy = JSON.parse(JSON.stringify(definition.persist(standard)));
        delete legacy.variant;
        expect(definition.restore(legacy).variant).toBe('standard');
    });

    it('legalCommands の色ヒントは0〜4だけ（虹色のヒントはない）', () => {
        const game = rainbowGame();
        expect(legalCommands(game).every(c => c.type !== 'clue' || c.kind === 'rank' || c.value < 5)).toBe(true);
    });
});
