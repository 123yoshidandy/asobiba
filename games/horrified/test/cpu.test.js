import { describe, it, expect } from 'vitest';
import { makeGame, clearBoard, give, L } from './helpers.js';
import { suggest, forecast, strikeOdds } from '../public/js/cpu-player.js';

// 袋・怪物カード・特典の山の並びと、ゲームの乱数を入れ替える（どれも見えない情報）
function hideShuffle(game) {
    game.bag.reverse();
    game.deck.reverse();
    game.perkDeck.reverse();
    game.random = () => 0.5;
}

describe('CPU の判断', () => {
    it('襲われる相手は、恐怖が上がりにくい方を選ぶ（全部は防げなくても、村人より持ち物のある英雄）', () => {
        const game = makeGame(2, { seed: 3, monsters: ['vampire', 'werewolf'] });
        clearBoard(game);
        give(game, 1, ['blue', 2], ['blue', 3]);
        game.villagers[0] = game.players[1].loc;
        game.prompt = { type: 'target', seat: 0, monster: 0, dice: 3, options: [{ kind: 'villager', id: 0 }, { kind: 'hero', id: 1 }] };
        expect(suggest(game, 0)).toEqual({ type: 'target', choice: 1 });
    });

    it('命中を防げる数を持っていれば、恐怖は上がらない', () => {
        expect(strikeOdds(2, false, 2).terror).toBe(0);
        expect(strikeOdds(3, false, 2).terror).toBeCloseTo(1 / 27);
        expect(strikeOdds(2, false, null).terror).toBeCloseTo(5 / 9);
        expect(strikeOdds(2, true, null).terror).toBeCloseTo(3 / 4);
    });

    it('次の怪物の番の見込みは、カードの並びで変わらず、夜明けを使えば0', () => {
        const game = makeGame(3, { seed: 11, level: 3 });
        const before = forecast(game);
        game.deck.reverse();
        expect(forecast(game)).toBe(before);
        game.skipMonster = true;
        expect(forecast(game)).toBe(0);
    });

    it('退治できるときは退治する', () => {
        const game = makeGame(2, { seed: 4, monsters: ['werewolf', 'vampire'], heroes: ['mayor', 'courier'] });
        clearBoard(game);
        game.monsters[0].task = 1;
        game.monsters[0].loc = L('広場');
        const items = give(game, 0, ['red', 5], ['red', 4]);
        expect(suggest(game, 0)).toEqual({ type: 'defeat', monster: 0, items: expect.arrayContaining(items) });
    });

    it.each([2, 3, 4])('%i人：見えない山の並びを入れ替えても、選ぶ手は変わらない', (count) => {
        const game = makeGame(count, { seed: 20 + count, level: 3 });
        for (let i = 0; i < 40 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const command = suggest(game, seat);
            const other = makeGame(count, { seed: 20 + count, level: 3 });
            game.commands.forEach(c => other.applyCommand(c.playerId, c.command));
            hideShuffle(other);
            expect(suggest(other, seat)).toEqual(command);
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
    });
});
