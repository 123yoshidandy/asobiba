/**
 * ドミニオンのカードモデル
 */

import { CARD_TYPES } from './card-types.js';

// カードクラス
// カードデータの値と効果（onPlay・onGain・onTrash など）をそのまま持つ。効果の種類はカードデータの各ファイルに書いてある
class Card {
    constructor(cardData) {
        Object.assign(this, cardData);
        delete this.count;

        // アタック・リアクションは isAttack・isReaction などで指定するので、種類の表示用に types へ加える
        const extraTypes = [];
        if (cardData.isAttack) extraTypes.push(CARD_TYPES.ATTACK);
        if (cardData.isReaction || cardData.reactionType) extraTypes.push(CARD_TYPES.REACTION);
        this.types = [...cardData.types, ...extraTypes.filter(type => !cardData.types.includes(type))];
    }

    // カードのタイプをチェックするユーティリティメソッド
    // 悟り（旭日の予言）が実現しているゲームでは、財宝はアクションでもある（Game.syncEnlightenment が切り替える）
    isType(type) {
        if (type === CARD_TYPES.ACTION && Card.treasuresAreActions && this.types.includes(CARD_TYPES.TREASURE)) return true;
        return this.types.includes(type);
    }

    // カードをプレイする（祝宴のように自分自身を扱う効果のため、カード自身も渡す）
    play(player, game) {
        // このターンにプレイしたかを覚える（笏）
        if (game) this.playedTurn = game.turnCount;
        // 山に置いたトークン（冒険）とチャンピオンのボーナスを最初に得る
        game?.applyPlayBonuses?.(player, this);
        // このターンにプレイしたアクションの数（共謀者）
        if (game?.turnState && this.isType(CARD_TYPES.ACTION)) {
            game.turnState.actionsPlayed++;
        }
        // 魅了の魔女：魅了を受けたプレイヤーが自分のターンに最初にプレイするアクションは、効果の代わりにカード+1・アクション+1
        if (game?.isEnchanted?.(player, this)) {
            player.drawCards(1);
            player.actions += 1;
            game.log(`${player.name}の${this.name}は魅了され、効果の代わりにカードを1枚引き、アクション+1を得ました`);
            return;
        }
        // 悟り（旭日の予言）：アクションフェーズにプレイした財宝は、効果の代わりにカード+1・アクション+1
        if (game?.isEnlightenedPlay?.(this)) {
            player.drawCards(1);
            player.actions += 1;
            game.log(`${player.name}は悟りで、${this.name}の効果の代わりにカードを1枚引き、アクション+1を得ました`);
            return;
        }
        // 効果を使う。習性（移動動物園）があるゲームでは、アクションカードは代わりに習性を使ってもよい
        // 無謀な（特性）の山のカードは、指示を2回行う
        const original = game?.isReckless?.(this)
            ? () => game.runNext(() => this.onPlay?.(player, game, this), () => this.onPlay?.(player, game, this))
            : () => this.onPlay?.(player, game, this);
        const useWays = this.isType(CARD_TYPES.ACTION) && (game?.getWays?.().length ?? 0) > 0;
        const resolve = useWays ? () => game.promptWay(player, this, original) : original;
        // プレイする前に起きる効果（浮浪児・窯）があれば、それを先に処理してから効果を使う
        // プレイした後に起きる効果（同盟の札）があれば、効果を解決し終えてから起こす
        const before = game?.getBeforePlaySteps?.(player, this) ?? [];
        const after = game?.getAfterPlayStep?.(player, this) ?? null;
        if (before.length > 0 || after) {
            game.runNext(...before, resolve, ...(after ? [after] : []));
            return;
        }
        resolve();
    }

    // このカードの勝利点（allCards はプレイヤーが持つすべてのカード）
    getVictoryPoints(allCards) {
        if (this.pointsFor) {
            return this.pointsFor(allCards);
        }
        return this.points ?? 0;
    }

    // 攻撃に対する反応を処理する
    react(player, game, attacker) {
        if (this.isReaction && this.onReact) {
            return this.onReact(player, game, attacker);
        }
        return false;
    }
}

// 財宝をアクションとしても扱うか（悟り）
Card.treasuresAreActions = false;

// クラスをエクスポート
export default Card;
