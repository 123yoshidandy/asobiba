// 入口のページのゲームのカード（#games > li[data-game]）と、フォルダ名→表示名の表。記録・履歴・部屋の3つが使う
export const gameCards = () => [...document.querySelectorAll('#games > li[data-game]')];

export const gameNames = (cards) => Object.fromEntries(cards.map((li) => [li.dataset.game, li.querySelector('.name')?.textContent ?? li.dataset.game]));
