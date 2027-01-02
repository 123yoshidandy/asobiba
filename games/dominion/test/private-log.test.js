import { describe, it, expect } from 'vitest';
import { createGame, makeCards } from './helpers.js';

const KINGDOM = ['haven', 'artisan', 'catacombs', 'mapmaker', 'cage', 'village', 'smithy', 'market', 'moat', 'cellar'];

describe('ほかの人も読む記録', () => {
    it('伏せたまま動かすカードの名前を書かない', () => {
        const game = createGame(['A', 'B'], KINGDOM, { colonies: false, shelters: false });
        const player = game.getCurrentPlayer();
        game.players.forEach(p => {
            p.hand = [];
            p.deck = makeCards(Array(20).fill('GOLD'));
            p.discard = [];
        });
        const play = (hand) => {
            player.hand = makeCards(hand);
            player.actions = 1;
            expect(game.playActionCard(0)).toBe(true);
        };
        const written = (action) => {
            const from = game.logs.length;
            action();
            return game.logs.slice(from).map(entry => entry.message).join('\n');
        };

        // 停泊所：脇に置いて、次のターンに手札へ
        play(['HAVEN', 'ESTATE']);
        game.resolvePrompt([player.hand.findIndex(card => card.id === 'estate')]);
        const haven = written(() => {
            game.endTurn();
            game.endTurn();
        });
        expect(haven).not.toContain('屋敷');

        // 職人：手札から山札の上へ
        play(['ARTISAN', 'DUCHY']);
        game.resolvePrompt([0]);
        const artisan = written(() => game.resolvePrompt([player.hand.findIndex(card => card.id === 'duchy')]));
        expect(artisan).not.toContain('公領');

        // 地下墓所：山札の上を見て手札へ
        play(['CATACOMBS']);
        expect(written(() => game.resolvePrompt(true))).not.toContain('金貨');

        // 地図作り：見た4枚から2枚を手札へ
        player.deck = makeCards(Array(20).fill('GOLD'));
        play(['MAPMAKER']);
        const mapmaker = written(() => game.resolvePrompt([0, 1]));
        expect(mapmaker.split('捨て')[0]).not.toContain('金貨');

        // 檻：脇に置いて、ターンの終わりに手札へ
        player.hand = makeCards(['CAGE', 'PROVINCE']);
        expect(game.enterBuyPhase()).toBe(true);
        game.playTreasure(player, player.hand[0]);
        game.processEffects();
        game.resolvePrompt([0]);
        player.coins = 20;
        const cage = written(() => {
            expect(game.buyCard('duchy')).toBe(true);
            game.endTurn();
        });
        expect(cage).not.toContain('属州');
    });
});
