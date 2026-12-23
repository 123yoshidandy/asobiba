/**
 * ドミニオンのプレイヤーモデル
 */

import Card from './card.js';
import { ALL_CARDS } from './card-data.js';
import { createRandom, createSeed } from './random.js';

// プレイヤークラス
class Player {
    constructor(name, id, isCPU = false) {
        this.name = name;
        this.id = id;
        this.isCPU = isCPU;  // CPUプレイヤーかどうか
        this.hand = [];      // 手札
        this.deck = [];      // 山札
        this.discard = [];   // 捨て札
        this.playArea = [];  // プレイエリア
        this.actions = 0;    // アクション数
        this.buys = 0;       // 購入数
        this.turnsTaken = 0; // ふつうの手番の数（追加のターンは数えない。同点のときに比べる）
        this._coins = 0;     // コイン数（coins で読み書きする。-1 財宝のトークンを反映するため）
        this.potions = 0;    // ポーション（錬金術。ポーションのコストのカードを購入するのに使う）
        this.random = createRandom(createSeed()); // シャッフルに使う乱数（Game がゲームのシード付きの乱数に差し替える）
        this.merchantBonus = 0;      // このターンにプレイした商人の数（最初の銀貨で財宝+1ずつ）
        this.hasPlayedSilver = false; // このターンに銀貨をプレイしたか
        
        // ===== 海辺 =====
        this.durations = [];          // 次のターンの開始時に効果がある持続カード { card, effect }
        this.setAside = [];           // 停泊所・封鎖で脇に置いたカード
        this.mats = { island: [], nativeVillage: [], tavern: [], exile: [] }; // 島マット・原住民の村マット・酒場マット（冒険）・追放マット（移動動物園）
        this.gainedThisTurn = [];     // このターンに獲得したカードのID（密輸人）
        this.gainedLastTurn = [];     // 直前のターンに獲得したカードのID
        this.gainedVictoryInBuyPhase = false; // 購入フェーズに勝利点カードを獲得したか（宝物庫）
        this.outpostPending = false;  // 前哨地による追加のターンを行うか
        this.sailorUses = 0;          // 獲得した持続カードをプレイできる残り回数（船乗り）
        this.monkeys = 0;             // 右隣のプレイヤーの獲得でカードを引く枚数（猿）
        this.blockades = [];          // 封鎖で脇に置いたカード { cardId, victims }
        this.corsairVictims = new Set();      // 私掠船の攻撃を受けているプレイヤー
        this.hasTrashedForCorsair = false;    // このターンに私掠船で財宝を廃棄したか
        
        // ===== 繁栄・収穫祭＆ギルドなど =====
        this.vpTokens = 0;            // 勝利点トークン（司教・記念碑など）
        this.coffers = 0;             // 財源（購入フェーズに使うと財宝+1ずつ）
        this.startOfTurnPlays = [];   // 次のターンの開始時にプレイする、脇に置いたカード（農場労働者）

        // ===== 冒険 =====
        this.pileTokens = {};         // 山に置いたトークン（plusCard・plusAction・plusBuy・plusCoin・minusCost・trashing → 山のID）
        this.minusCardToken = false;  // 次にカードを引くとき1枚少なく引く（-1 カードのトークンが山札の上にある）
        this.minusCoinToken = false;  // 次に財宝を得るとき1少なく得る（-1 財宝のトークンを持っている）
        this.journeyFaceUp = true;    // 旅のトークンが表か（裏返すたびに変わる）
        this.inheritance = null;      // 相続で屋敷のトークンを置いたカードのID（屋敷がそのカードとしてプレイできる）

        // ===== 帝国 =====
        this.debt = 0;                // 負債（返すまでカードやイベントを購入できない）
        this.enchantedVictims = new Set();    // 次のターンまで、最初のアクションが効果を失うプレイヤー（魅了の魔女）
        this.donatePending = false;   // このターンの後に寄付を行う

        // ===== 夜想曲 =====
        this.states = { deluded: false, envious: false, miserable: 0 }; // 状態（妄想・羨望・不幸。不幸は2で二重の不幸）
        this.keptBoons = [];          // クリーンアップまで手元に残す祝福
        this.guarded = false;         // 次のターンまで、他のプレイヤーのアタックの影響を受けない（守護者）

        // ===== ルネサンス =====
        this.villagers = 0;           // 村人（アクションフェーズに使うとアクション+1ずつ）
        this.projects = new Set();    // 自分のキューブを置いたプロジェクトのID
        this.sinisterPlotTokens = 0;  // 陰謀の企てに置いたトークンの数

        // ===== 移動動物園 =====
        this._actions = 0;            // アクション数（actions で読み書きする。雪深い村の後は増えない）
        this.noMoreActions = false;   // このターン、これ以上アクション+を受けない（雪深い村）
        this.trashedThisTurn = 0;     // このターンに廃棄したカードの数（ヤギ飼い）
        this.trashedLastTurn = 0;     // 直前の自分のターンに廃棄したカードの数
        this.gatekeeperVictims = new Set(); // 次のターンまで、獲得したカードを追放させるプレイヤー（門番）
        this.hauntedVictims = new Set();      // 次のターンまで、購入すると手札を山札に置くプレイヤー（幽霊の森）
        this.swampHagVictims = new Map();     // 次のターンまで、購入すると呪いを獲得するプレイヤーと回数（沼の妖婆）

        // ===== 同盟 =====
        this.favors = 0;              // 恩恵トークン（同盟の札の効果に使う）
        this.shuffleCount = 0;        // 捨て札をシャッフルして山札にした回数（密使）
        this.onShuffle = null;        // シャッフルしたときの効果（占星術師団・石工団。Game が設定する）
        this.skipTurns = 0;           // 飛ばす自分のターンの数（リッチ）
        this.highwaymanVictims = new Set(); // 次のターンまで、毎ターン最初の財宝が何もしないプレイヤー（辻強盗）
        this.warlordVictims = new Set();    // 次のターンまで、場に2枚以上あるアクションを手札からプレイできないプレイヤー（将軍）

        // ===== 略奪 =====
        this.waits = [];              // 「次に〜したとき」まで場に残るカード { card, kind, onTrigger, duration }
        this.frigateVictims = new Set();    // 次のターンまで、アクションをプレイした後で手札を4枚にするプレイヤー（フリゲート艦）
        this.prepared = [];           // 次のターンの開始時にプレイする、準備で脇に置いたカード

        // ===== 旭日 =====
        this.bidingTime = [];         // 次のターンの開始時に手札に戻す、好機到来で脇に置いた手札
        this.gainedGold = false;      // このゲームで金貨を獲得したか（金継ぎ）

        // ===== リアルタイムモード =====
        this.deferredEffects = [];    // 他のプレイヤーの番に受けた効果。次の番の開始時に順に受ける（攻撃・議事堂など）
    }

    // アクション数。雪深い村をプレイした後は、このターンはそれ以上増えない
    get actions() {
        return this._actions;
    }

    set actions(value) {
        if (value > this._actions && this.noMoreActions) return;
        this._actions = value;
    }

    // コイン（財宝）。増えるときに -1 財宝のトークンがあれば、1少なく得てトークンを戻す
    get coins() {
        return this._coins;
    }

    // カメレオンの習性で使っている間は、財宝+の代わりに同じ枚数のカードを引く（カードの効果で直接足す財宝も含む）
    set coins(value) {
        if (value > this._coins && this.chameleonActive) {
            const amount = value - this._coins;
            this.chameleonActive = false;
            this.drawCards(amount);
            this.chameleonActive = true;
            return;
        }
        if (value > this._coins && this.minusCoinToken) {
            this.minusCoinToken = false;
            value -= 1;
        }
        this._coins = value;
    }
    
    // カードを手札・山札・捨て札・脇から取り除く（どこにもなければ false）
    removeCard(card) {
        for (const zone of [this.hand, this.deck, this.discard, this.setAside, this.playArea]) {
            const index = zone.indexOf(card);
            if (index >= 0) {
                zone.splice(index, 1);
                return true;
            }
        }
        return false;
    }
    
    // 持続カードを登録し、次のターンの開始時まで場に残す（effect が null なら場に残るだけ）
    // permanent なら、ゲームの終わりまで場に残り、毎ターンの開始時に効果がある（雇人・チャンピオン）
    // keepIf を渡すと、クリーンアップの直前にそれが偽なら場に残さない（守備隊：トークンがなければ残らない）
    addDuration(card, effect, { permanent = false, keepIf = null } = {}) {
        this.durations.push({ card, effect, permanent, keepIf });
    }

    // クリーンアップの直前に、残す条件を満たさなくなった持続を外す（外れたカードに合わせて残した玉座の間なども外す）
    dropFinishedDurations() {
        for (;;) {
            const kept = this.durations.filter(duration => !duration.keepIf || duration.keepIf());
            if (kept.length === this.durations.length) return;
            this.durations = kept;
        }
    }
    
    // 持続の効果が残っていて、クリーンアップで場に残すカードか
    hasPendingDuration(card) {
        return this.durations.some(duration => duration.card === card);
    }
    
    // プレイヤーが持つすべてのカード（マットや脇に置いたカードも含む）
    getAllCards() {
        return [
            ...this.hand, ...this.deck, ...this.discard, ...this.playArea,
            ...this.setAside, ...this.mats.island, ...this.mats.nativeVillage, ...this.mats.tavern, ...this.mats.exile
        ];
    }
    
    // 初期デッキを作成（shelters なら屋敷の代わりに避難所の3枚を入れる。heirlooms の家宝は銅貨の代わりに入れる）
    createInitialDeck({ shelters = false, heirlooms = [] } = {}) {
        // 初期デッキは銅貨7枚と屋敷3枚
        for (let i = 0; i < 7 - heirlooms.length; i++) {
            this.deck.push(new Card(ALL_CARDS.COPPER));
        }
        heirlooms.forEach(id => this.deck.push(new Card(ALL_CARDS[id.toUpperCase()])));
        const others = shelters ? ['HOVEL', 'NECROPOLIS', 'OVERGROWN_ESTATE'] : ['ESTATE', 'ESTATE', 'ESTATE'];
        others.forEach(id => this.deck.push(new Card(ALL_CARDS[id])));
        
        // デッキをシャッフル
        this.shuffleDeck();
    }
    
    // デッキをシャッフル
    shuffleDeck() {
        for (let i = this.deck.length - 1; i > 0; i--) {
            const j = Math.floor(this.random() * (i + 1));
            [this.deck[i], this.deck[j]] = [this.deck[j], this.deck[i]];
        }
        // 影（旭日）：シャッフルしたとき、山札の一番下に置く
        const shadows = this.deck.filter(card => card.types.includes('shadow'));
        if (shadows.length > 0) this.deck = [...this.deck.filter(card => !shadows.includes(card)), ...shadows];
        // 星図：シャッフルしたとき、1枚を選んで一番上に置く（引く途中では選べないので、勝利点・呪い以外で一番高いカードを置く）
        if (this.projects?.has('star_chart') && this.deck.length > 1) {
            const candidates = this.deck.filter(card => !card.types.includes('victory') && !card.types.includes('curse'));
            const best = candidates.sort((a, b) => b.cost - a.cost)[0];
            if (best) this.deck.unshift(...this.deck.splice(this.deck.indexOf(best), 1));
        }
        this.onShuffle?.();
    }
    
    // 山札の一番上のカードを取り出す。山札が空なら捨て札をシャッフルして山札にする（どちらも空なら null）
    takeTopCard() {
        if (this.deck.length === 0) {
            if (this.discard.length === 0) {
                return null;
            }
            this.deck = [...this.discard];
            this.discard = [];
            this.shuffleCount++;
            this.shuffleDeck();
        }
        return this.deck.shift();
    }
    
    // カードを引く（指定枚数）
    drawCards(count) {
        const drawnCards = [];
        // カメレオンの習性で使っている間は、カードを引く代わりに財宝を得る
        if (this.chameleonActive && count > 0) {
            this.chameleonActive = false;
            this.coins += count;
            this.chameleonActive = true;
            return drawnCards;
        }
        // -1 カードのトークンが山札の上にあれば、1枚少なく引いてトークンを戻す
        if (count > 0 && this.minusCardToken) {
            this.minusCardToken = false;
            count -= 1;
        }
        
        for (let i = 0; i < count; i++) {
            const card = this.takeTopCard();
            if (!card) break;
            this.hand.push(card);
            drawnCards.push(card);
        }
        
        return drawnCards;
    }
    
    // カードを捨てる
    discardCard(cardIndex) {
        if (cardIndex >= 0 && cardIndex < this.hand.length) {
            const card = this.hand.splice(cardIndex, 1)[0];
            this.discard.push(card);
            return card;
        }
        return null;
    }
    
    // カードを廃棄する（サプライに戻す）
    trashCard(cardIndex) {
        if (cardIndex >= 0 && cardIndex < this.hand.length) {
            return this.hand.splice(cardIndex, 1)[0];
        }
        return null;
    }
    
    // カードをプレイする
    playCard(cardIndex, game) {
        if (cardIndex >= 0 && cardIndex < this.hand.length) {
            const card = this.hand.splice(cardIndex, 1)[0];
            this.playArea.push(card);
            
            // カードの効果を適用
            card.play(this, game);
            
            return card;
        }
        return null;
    }
    
    // カードを獲得する（サプライから）
    gainCard(cardId, destination = 'discard') {
        // ALL_CARDSのキーは大文字なので、どちらのIDでも受け付ける
        const card = new Card(ALL_CARDS[cardId.toUpperCase()]);
        
        if (destination === 'hand') {
            this.hand.push(card);
        } else if (destination === 'deck') {
            this.deck.unshift(card); // 山札の一番上に置く
        } else if (destination === 'setAside') {
            this.setAside.push(card);
        } else {
            this.discard.push(card); // デフォルトは捨て札に加える
        }
        
        return card;
    }
    
    // クリーンアップフェーズ（前哨地の追加のターンの前は3枚だけ引く）
    cleanup(drawCount = 5) {
        // 手札と場のカードを捨て札にする（効果の残っている持続カードは場に残す）
        const staying = this.playArea.filter(card => this.hasPendingDuration(card));
        this.discard.push(...this.hand, ...this.playArea.filter(card => !staying.includes(card)));
        this.hand = [];
        this.playArea = staying;
        
        // 新しいターンのために引く
        this.drawCards(drawCount);
        
        // アクション、購入、コインをリセット
        this.actions = 1;
        this.buys = 1;
        this.coins = 0;
        this.potions = 0;
        this.merchantBonus = 0;
        this.hasPlayedSilver = false;
        this.sailorUses = 0;
    }
    
    // プレイヤーの勝利点を計算
    calculateVictoryPoints() {
        let points = 0;
        
        // すべてのカード（手札、山札、捨て札、場のカード、マットなど）を調べる
        const allCards = this.getAllCards();
        
        allCards.forEach(card => {
            points += card.getVictoryPoints(allCards);
        });
        // 不幸の状態（不幸は -2、二重の不幸は -4）
        points -= 2 * this.states.miserable;
        // 酒場マットにあるときだけ勝利点のあるカード（遠隔地）
        this.mats.tavern.forEach(card => {
            points += card.tavernPoints ?? 0;
        });
        
        return points + this.vpTokens;
    }
}

// クラスをエクスポート
export default Player;