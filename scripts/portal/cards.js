// 入口のページのゲームのカード（#games > li[data-game]）と、フォルダ名→表示名の表。記録・履歴・部屋の3つが使う
export const gameCards = () => [...document.querySelectorAll('#games > li[data-game]')];

// フォルダ名→アイコンの画像の場所（入口のカードの <img> と同じもの。なければ載せない）
export const gameIcons = (cards) => Object.fromEntries(cards.map((li) => [li.dataset.game, li.querySelector('img')?.getAttribute('src') ?? '']));

export const gameNames = (cards) => Object.fromEntries(cards.map((li) => [li.dataset.game, li.querySelector('.name')?.textContent ?? li.dataset.game]));
