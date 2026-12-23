import { describe, it, expect, beforeEach } from 'vitest';
import Game from '../public/js/game.js';
import {
    chooseActionCard,
    chooseCardToBuy,
    choosePromptAnswer,
    runCpuStep,
    normalizeLevel
} from '../public/js/cpu-player.js';
import { createGame, makeCards } from './helpers.js';

describe('CPUプレイヤー', () => {
    let game;
    let cpu;

    beforeEach(() => {
        game = createGame([{ name: 'CPU1', isCPU: true }, { name: 'CPU2', isCPU: true }]);
        cpu = game.getCurrentPlayer();
    });

    describe('アクションカードの選択', () => {
        it('アクションを増やすカードをターミナルより先にプレイする', () => {
            cpu.hand = makeCards(['SMITHY', 'VILLAGE', 'COPPER']);
            expect(chooseActionCard(cpu)).toBe(1);
        });

        it('廃棄するカードがなければ礼拝堂はプレイしない', () => {
            cpu.hand = makeCards(['CHAPEL', 'COPPER', 'SILVER']);
            expect(chooseActionCard(cpu)).toBe(-1);
        });

        it('廃棄が必須のカードは、要らないカードがなければプレイしない（デッキを削り切らない）', () => {
            for (const key of ['JUNK_DEALER', 'RICE_BROKER', 'APPRENTICE']) {
                cpu.hand = makeCards([key, 'GOLD', 'PROVINCE']);
                expect(chooseActionCard(cpu), key).toBe(-1);
                cpu.hand = makeCards([key, 'ESTATE']);
                expect(chooseActionCard(cpu), key).toBe(0);
            }
        });

        it('アクションが残っていなければプレイしない', () => {
            cpu.hand = makeCards(['VILLAGE']);
            cpu.actions = 0;
            expect(chooseActionCard(cpu)).toBe(-1);
        });
    });

    describe('購入するカードの選択', () => {
        it('8コインなら属州を買う', () => {
            cpu.coins = 8;
            expect(chooseCardToBuy(cpu, game)).toBe('province');
        });

        it('序盤の6コインなら金貨、終盤なら公領を買う', () => {
            cpu.coins = 6;
            expect(chooseCardToBuy(cpu, game)).toBe('gold');

            game.supply.province = 3;
            expect(chooseCardToBuy(cpu, game)).toBe('duchy');
        });

        it('序盤の5コインなら魔女を買い、すでにターミナルが多ければ買わない', () => {
            cpu.coins = 5;
            expect(chooseCardToBuy(cpu, game)).toBe('witch');

            cpu.deck.push(...makeCards(['SMITHY']));
            expect(chooseCardToBuy(cpu, game)).toBe('laboratory');
        });

        it('2コインでは序盤は何も買わない', () => {
            cpu.coins = 2;
            expect(chooseCardToBuy(cpu, game)).toBeNull();
        });
    });

    describe('カード選択', () => {
        it('地下室では勝利点と呪いを捨てる', () => {
            cpu.hand = makeCards(['ESTATE', 'COPPER', 'CURSE', 'DUCHY']);
            const selection = choosePromptAnswer(
                { type: 'select', purpose: 'cellar-discard', player: cpu, cards: cpu.hand, min: 0, max: 4 }, game);
            expect(selection).toEqual([0, 2, 3]);
        });

        it('礼拝堂では呪いと屋敷だけを最大枚数まで廃棄する', () => {
            cpu.hand = makeCards(['ESTATE', 'DUCHY', 'CURSE', 'ESTATE', 'ESTATE', 'COPPER']);
            const selection = choosePromptAnswer(
                { type: 'select', purpose: 'chapel-trash', player: cpu, cards: cpu.hand, min: 0, max: 3 }, game);
            expect(selection).toEqual([0, 2, 3]);
        });
    });

    it('人間の手番では何もしない', () => {
        cpu.isCPU = false;
        const phase = game.phase;
        runCpuStep(game, 'strong');
        expect(game.phase).toBe(phase);
    });

    it('CPU同士で最後までゲームを進められる', () => {
        for (let round = 0; round < 20; round++) {
            const cpuGame = new Game([{ name: 'CPU1', isCPU: true }, { name: 'CPU2', isCPU: true }], { seed: 500 + round });
            cpuGame.setup();

            let steps = 0;
            while (cpuGame.phase !== 'end' && steps < 10000) {
                runCpuStep(cpuGame, 'strong');
                steps++;
            }

            expect(cpuGame.phase).toBe('end');
            expect(cpuGame.winner).toBeDefined();
        }
    });
});

describe('CPU の強さ', () => {
    // 2人戦を、席を入れ替えながら重ねて、1人目の強さの勝ち数を数える（同点は半分）
    const winsOf = (level, rival, games) => {
        let wins = 0;
        for (let i = 0; i < games; i++) {
            const game = new Game([{ name: 'CPU1', isCPU: true }, { name: 'CPU2', isCPU: true }], { seed: 900 + i });
            game.setup();
            const seat = i % 2;
            for (let step = 0; step < 20000 && game.phase !== 'end'; step++) {
                const actor = game.pendingPrompt ? game.pendingPrompt.player : game.getCurrentPlayer();
                runCpuStep(game, game.getController(actor).id === seat ? level : rival);
            }
            expect(game.phase).toBe('end');
            const points = game.players.map(player => game.calculateScore(player));
            if (points[seat] > points[1 - seat]) wins += 1;
            else if (points[seat] === points[1 - seat]) wins += 0.5;
        }
        return wins;
    };

    it('旧い名前や指定のない値は読み替える', () => {
        expect(normalizeLevel(undefined)).toBe('normal');
        expect(normalizeLevel('hard')).toBe('strong');
    });

    it('つよいはふつうに、ふつうはやさしいに勝ち越す', () => {
        expect(winsOf('strong', 'normal', 60)).toBeGreaterThan(36);
        expect(winsOf('normal', 'easy', 30)).toBeGreaterThan(24);
    }, 120000);
});
