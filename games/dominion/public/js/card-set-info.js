/**
 * 使うカードのセット（拡張）の表示：名前・難しさと説明・選んでいるセットの要約
 * タイトル画面の選ぶ画面と、オンラインのロビー（共通部品の NetplayLobby の設定）で同じものを使う
 */

import { CARD_SETS, CARD_SET_LABELS } from './card-types.js';

// 使うカードのセットの表示名（「基本・海辺」のように並べる）
export const cardSetLabel = (sets) => Object.values(CARD_SETS).filter(set => sets.includes(set)).map(set => CARD_SET_LABELS[set]).join('・');

// プルダウンの見出しに出す、選んでいるセットの要約
export const cardSetSummary = (sets) => {
    const all = Object.values(CARD_SETS);
    if (all.every(set => sets.includes(set))) return `すべて（${all.length}セット）`;
    if (sets.length === 1 && sets[0] === CARD_SETS.BASE) return '基本のみ';
    return cardSetLabel(sets);
};

// 拡張を選ぶ画面に出す、各セットの難しさ（★1〜3）と、そのセットならではのルールの説明
export const CARD_SET_INFO = {
    base: { level: 1, text: '最初の1セット。特別なルールはなく、ドミニオンの基本だけで遊べる' },
    intrigue: { level: 1, text: '選択肢から選ぶカードや、勝利点とアクションを兼ねるカード。新しいルールはほとんどない' },
    seaside: { level: 2, text: '持続カード：次のターンの開始時まで場に残り、もう一度効果がある。島などのマットも使う' },
    prosperity: { level: 2, text: '白金貨と植民地で、大きな額の長めのゲームになる。勝利点トークン、効果のある財宝' },
    hinterlands: { level: 2, text: '獲得したとき・捨て札にしたときなど、プレイ以外のときに起きる効果が多い' },
    cornucopia_guilds: { level: 2, text: '財源（あとで使えるコイン）、超過支払い（多く払うと追加の効果）、褒賞、いろいろなカードを集めると得なカード' },
    alchemy: { level: 2, text: 'コストにポーションが必要なカード。ポーションを買ってから強いカードを狙う' },
    dark_ages: { level: 3, text: '廃棄がテーマ。廃墟・避難所・騎士・略奪品など、決まった中身の山やサプライ外のカードが多い' },
    adventures: { level: 3, text: 'イベント（購入する効果）、酒場マットに置いて後で呼び出すカード、山に置くトークン、上位のカードに変わるトラベラー' },
    empires: { level: 3, text: '負債（あとで返すコスト）、勝利点トークン、得点や獲得に効くランドマーク、2種で1山のカード' },
    nocturne: { level: 3, text: '購入の後の夜フェイズ、ランダムに受ける祝福と呪詛、初期デッキに入る家宝' },
    renaissance: { level: 2, text: '村人（あとで使えるアクション）、1人1回キューブを置くプロジェクト、持ち主が移るアーティファクト' },
    menagerie: { level: 3, text: '追放マット、馬、アクションの代わりに使える習性、イベント' },
    allies: { level: 3, text: '連絡役で恩恵トークンを集めて同盟の効果を使う。4種で1山の山は「回す」と一番上が変わる' },
    plunder: { level: 3, text: '強い財宝の分捕り品、「次に〜したとき」まで場に残る持続カード、山に効果を足す特性、イベント' },
    rising_sun: { level: 3, text: '山札からもプレイできる影、前兆で☀を取り除くと実現してゲームが変わる予言、負債、イベント' }
};

// NetplayLobby の設定（複数を選ぶ欄）：セットごとの名前・難しさの印（★）・説明
export const CARD_SETS_SETTING = {
    key: 'cardSets',
    label: '拡張',
    type: 'multi',
    options: Object.values(CARD_SETS).map(set => ({
        value: set,
        label: CARD_SET_LABELS[set],
        tag: '★'.repeat(CARD_SET_INFO[set].level) + '☆'.repeat(3 - CARD_SET_INFO[set].level),
        note: CARD_SET_INFO[set].text
    })),
    presets: [{ label: 'すべて選ぶ', values: 'all' }, { label: '基本のみ', values: [CARD_SETS.BASE] }],
    summary: cardSetSummary
};
