import { describe, it, expect } from 'vitest';
import { blockedNote } from '../public/js/ui/sheets.js';
import { startedGame, arrange, C } from './helpers.js';

const FIRE = 'basic-fire-energy';

function midGame() {
    const game = startedGame(1);
    game.turn = 3;
    game.players.forEach(player => { player.turnsTaken = 2; });
    game.turnState.energyAttached = false;
    return { game, me: game.current };
}

describe('使えない理由', () => {
    it('にげる：ベンチがいない・エネルギー不足・使用済み・ねむりを区別し、にげられるときは出さない', () => {
        const { game, me } = midGame();
        const player = arrange(game, me, { active: C.charmander, bench: [] });
        const retreat = () => game.getLegalActions(me).reasons.retreat;
        expect(retreat()).toBe('ベンチにポケモンがいません');
        arrange(game, me, { active: C.charmander, bench: [C.pikachu] });
        expect(retreat()).toBe('にげるためのエネルギーが足りません');
        arrange(game, me, { active: { id: C.charmander, energies: [FIRE, FIRE, FIRE] }, bench: [C.pikachu] });
        expect(retreat()).toBeNull();
        player.active.rotation = 'asleep';
        expect(retreat()).toBe('ねむりのポケモンはにげられません');
        game.turnState.retreated = true;
        expect(retreat()).toBe('にげるはこの番にもう使いました');
    });

    it('特性のないポケモンには、特性の理由を出さない', () => {
        const { game, me } = midGame();
        arrange(game, me, { active: C.charmander, bench: [] });
        expect(game.getLegalActions(me).reasons.abilities).toEqual({});
    });

    it('同じ理由のワザはまとめ、1件1行にする', () => {
        expect(blockedNote({
            attacks: [{ name: 'A', reason: 'エネルギーが足りません' }, { name: 'B', reason: 'エネルギーが足りません' }, { name: 'C', reason: null }],
            retreat: 'にげるはこの番にもう使いました',
            abilities: [{ name: '特性', reason: undefined }]
        })).toBe('A・B：エネルギーが足りません\nにげる：にげるはこの番にもう使いました');
    });
});
