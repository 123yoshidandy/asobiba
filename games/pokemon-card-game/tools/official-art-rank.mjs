// 標準の版ほど小さい。SAR・UR・プロモのように「絵違いの特別な版」は後ろ。rarity のデータがない版（None・未設定）は、標準と特別の間に置く
export const RARITY_RANK = {
    'Common': 0, 'Uncommon': 1, 'Rare': 2, 'Holo Rare': 3, 'Double rare': 4, 'ACE SPEC Rare': 4, 'Radiant Rare': 4,
    'Classic Collection': 5, 'Triple Rare': 6, 'Character Rare': 7, 'Character Super Rare': 8, 'Shiny rare': 8,
    'Ultra Rare': 9, 'Illustration rare': 9, 'Shiny Ultra Rare': 10, 'Special illustration rare': 10,
    'Hyper rare': 11, 'Secret Rare': 11, 'Black White Rare': 11, 'Mega Hyper Rare': 11, 'Promo': 12
};
export const UNKNOWN_RANK = 5;
export const rarityRank = rarity => RARITY_RANK[rarity] ?? UNKNOWN_RANK;
