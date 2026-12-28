/**
 * 本体に専用の入り口がいる特性（「カード名/特性名」で引く）
 *
 * hooks の名前は HOOKS.md。onTurnDraw・onPrizeTaken・onHandDiscarded・returnsOnKnockout・ignoresStadium も同じ
 */

const own = (game, source, pokemon) => game.ownerOf(pokemon) === source.player;
const opposing = (game, source, pokemon) => game.ownerOf(pokemon) !== source.player;
const passive = (hooks, more = {}) => ({ type: 'passive', hooks, ...more });
const isBasicEnergy = card => card.kind === 'energy' && card.basic;

export const ABILITY_EFFECTS = {
    'モロバレル/どっきりほうし': passive({}, {
        onHandDiscarded: (game, player) => {
            const opponent = game.opponentOf(player);
            game.log(`モロバレルの特性「どっきりほうし」`);
            game.discardHand(opponent);
        }
    }),
    'ガメノデス/ロストブロック': passive({
        prizesToLostZone: (game, source, taker) => taker !== source.player && !game.leaving?.has(source.pokemon)
    }),
    'メタグロス/きんきゅうエントリー': passive({}, {
        onTurnDraw: (game, player, inst) => {
            game.benchFromHand(player, inst);
            game.draw(player, 3);
        }
    }),
    'ランクルス/くちないさいぼう': passive({}, { returnsOnKnockout: true }),
    'マルヤクデ/オーバーヒーター': passive({
        keepsBurn: (game, source, pokemon) => opposing(game, source, pokemon)
    }),
    'ガラル マタドガス/エナジーファクトリー': passive({
        basicEnergyProvides: (game, source, pokemon, inst, card) => (own(game, source, pokemon) && card.energyType === 'darkness'
            && game.topCard(pokemon).name.includes('マタドガス') ? ['darkness', 'darkness'] : null)
    }),
    'ヨクバリス/ふてぶてしっぽ': passive({
        keepsEnergy: (game, source, pokemon) => own(game, source, pokemon)
    }),
    'ホーホー/みはりばん': passive({
        keepsEnergy: (game, source, pokemon, inst, to) => to === 'discard' && own(game, source, pokemon)
            && source.player.bench.includes(pokemon) && isBasicEnergy(game.cardOf(inst))
    }),
    'ヌメルゴン/ぬるぬるルーム': passive({
        attachNeedsCoin: (game, source, player) => player !== source.player && source.player.active === source.pokemon
    }),
    'マホイップ/ついかオーダー': passive({
        keepsTurnAfter: (game, source, player, name) => name === 'マスター' && player === source.player && player.active === source.pokemon
    }),
    'ベトベトン/どくぶくろ': passive({
        keepsPoison: (game, source, pokemon) => opposing(game, source, pokemon)
    }),
    'サンド/すなでかくす': passive({
        sealsTrainersToDeck: (game, source, player) => player !== source.player
    }),
    'ラッキー/ラッキーボーナス': passive({}, {
        onPrizeTaken: (game, player, inst) => {
            game.benchFromHand(player, inst);
            if (!game.flipCoin(player) || player.prizes.length === 0) return;
            const taken = player.prizes.splice(0, 1);
            game.recordPrizesTaken(player, 1);
            game.runNext(...game.receivePrizes(player, taken, () => game.log(`${player.name}はサイドを1枚多く取った（残り${player.prizes.length}枚）`)));
            game.checkWinner();
        }
    }),
    'キョジオーン/めぐみのしお': passive({
        onCheckup: (game, source) => game.inPlay(source.player).filter(pokemon => pokemon.damage > 0).forEach(pokemon => game.heal(pokemon, 20))
    }),
    'ユキノオー/いてつくわざわい': passive({
        blockHeal: () => true
    }),
    'ケッキング/にどね': passive({
        sleepCoins: (game, source, pokemon) => (pokemon === source.pokemon ? 2 : null)
    }),
    'ルナトーン/しんげつ': passive({}, { ignoresStadium: 'ソルロック' }),
    'リククラゲ/ねんきんコロニー': passive({
        sealsToHand: (game, source, player) => player !== source.player
    })
};
