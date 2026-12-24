import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { setupGame, cardOf, players } from './helpers.js';

const mons = ['rhydon', 'golduck', 'slowbro', 'starmie'];
const expert = [['squirtle', 'charmander'], ['pidgey', 'machop'], ['gastly', 'pikachu'], ['vulpix', 'meowth']];

describe('使えないカードの理由', () => {
    it('使えないカードには、判定の文が付く', () => {
        const game = setupGame({ mons, hands: ['kurae potion yokete'] });
        game.turn.paralyzed = true;
        const { options } = createGameView(game, 0);
        expect(options.cards[cardOf(game, 0, 'kurae')].reason).toBe('まひで攻撃できません');
        expect(options.cards[cardOf(game, 0, 'potion')].reason).toBe('HP は最大です');
        expect(options.cards[cardOf(game, 0, 'yokete')].reason).toBe('「よけて！」は攻撃を受けたときに使います');
    });

    it('ちからのハチマキを使えないときは理由が付く', () => {
        const game = setupGame({ mons, hands: ['choiceBand kurae kurae'] });
        game.applyCommand(0, { type: 'play', card: cardOf(game, 0, 'choiceBand') });
        expect(createGameView(game, 0).options.bandReason).toBeNull();
        game.turn.paralyzed = true;
        expect(createGameView(game, 0).options.bandReason).toBe('まひで攻撃できません');
    });
});

describe('玄人の回復の対象', () => {
    it('バトルが満タンでも、ベンチが減っていれば選べる', () => {
        const game = setupGame({ mode: 'expert', mons: expert, hands: ['potion'] });
        game.players[0].pokemon[1].hp -= 1;
        const card = cardOf(game, 0, 'potion');
        const option = createGameView(game, 0).options.cards[card];
        expect(option.targets).toEqual([0]);
        expect(option.slots[0]).toEqual([1]);
    });
});

describe('受けるダメージ', () => {
    it('問いのダメージは、受けたときに減る HP と同じ', () => {
        const game = setupGame({ mons, hands: ['kurae', 'yokete'] });
        game.applyCommand(0, { type: 'play', card: cardOf(game, 0, 'kurae'), target: 1 });
        const { damage } = createGameView(game, 1).prompt;
        const before = game.players[1].pokemon[0].hp;
        game.applyCommand(1, { type: 'respond', choice: 'take' });
        expect(before - game.players[1].pokemon[0].hp).toBe(damage);
        expect(createGameView(game, 0).prompt).toBeNull();
    });
});

describe('何も起きないレベルアップ', () => {
    const capped = () => {
        const game = setupGame({ mons, hands: ['rareCandy mew'] });
        const m = game.players[0].pokemon[0];
        m.maxHp = m.baseHp + 2;
        m.hp = m.maxHp;
        return game;
    };

    it('基本ルールでは、最大 HP が上限で満タンなら、アメもミュウも使えない', () => {
        const game = capped();
        for (const key of ['rareCandy', 'mew']) {
            expect(game.applyCommand(0, { type: 'play', card: cardOf(game, 0, key) })).toBe(false);
            expect(game.lastError).toBe('HP も最大 HP も上限です（元の +2 まで）');
        }
    });

    it('HP が減っていれば使える', () => {
        const game = capped();
        game.players[0].pokemon[0].hp -= 1;
        expect(game.applyCommand(0, { type: 'play', card: cardOf(game, 0, 'rareCandy') })).toBe(true);
    });

    it('記録の再現では、以前に通った手をそのまま通す', () => {
        const game = capped();
        game.replaying = true;
        expect(game.validate(0, { type: 'play', card: cardOf(game, 0, 'rareCandy') })).toBeNull();
        expect(Game.replay(players(4), { seed: 1 }, []).replaying).toBe(false);
    });
});
