// 入口のページの「新しいゲーム」のお知らせ（画面を持たない部分）。ブラウザと node のテストの両方で読む
// 追加日（scripts/portal/added.json。カードの data-added）は日の単位なので、見たところまでを
// { date: いちばん新しい追加日, games: その日に足されていたゲーム } で端末に覚える（同じ日にあとから足されたものも分かる）
export const NEWS_KEY = 'portal.news-seen';
// 1行に名前を出す本数（残りは「ほか◯本」）
export const NEWS_NAMES = 3;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dated = (games) => games.filter((g) => DATE.test(g.added ?? ''));

// いま一覧にあるものを、すべて見たことにする印
export const markOf = (games) => {
    const date = dated(games).reduce((max, g) => (g.added > max ? g.added : max), '');
    return { date, games: dated(games).filter((g) => g.added === date).map((g) => g.game) };
};
// 印より後に足されたゲーム（新しい順。同じ日は一覧の順）
export const newSince = (games, mark) => dated(games)
    .filter((g) => g.added > mark.date || (g.added === mark.date && !mark.games.includes(g.game)))
    .sort((a, b) => (a.added < b.added ? 1 : a.added > b.added ? -1 : 0));

export const newsText = (names) => {
    const rest = names.length - NEWS_NAMES;
    return `新しいゲーム ${names.length}本：${names.slice(0, NEWS_NAMES).join('・')}${rest > 0 ? ` ほか${rest}本` : ''}`;
};

export function createNews({ storage }) {
    const save = (games) => {
        try {
            storage?.setItem(NEWS_KEY, JSON.stringify(markOf(games)));
        } catch {
            // 保存できなくても、一覧は使える
        }
    };
    return {
        // 知らせるゲーム。初めて（印がない・壊れている）なら、いまのところを覚えて何も出さない。保存が使えなければ出さない
        check(games) {
            let mark = null;
            try {
                if (!storage) return [];
                mark = JSON.parse(storage.getItem(NEWS_KEY) ?? 'null');
            } catch {
                mark = null;
            }
            if (!mark || typeof mark.date !== 'string' || !Array.isArray(mark.games)) {
                save(games);
                return [];
            }
            return newSince(games, mark);
        },
        // 閉じた：次に増えるまで出さない
        dismiss: save
    };
}
