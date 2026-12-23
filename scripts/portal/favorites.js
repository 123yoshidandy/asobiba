// 入口のページのお気に入り（画面を持たない部分）。ブラウザと node のテストの両方で読む
// - ログインしていなければ、端末（localStorage の portal.favorites）だけに置く
// - ログインしていれば、サーバー（記録の API の GET・PUT /favorites）に置き、ほかのスマホでも同じになる
//   端末には写し（portal.favorites.account の games）と、まだ送れていない付け外し（changes：ゲーム → 付けた true・外した false）を持つ
//   送るときは、必ずサーバーの一覧を読んでから、付け外しだけを当てて PUT する（古い写しや空の写しで、サーバーの一覧を置き換えない）
//   読めなければ送らず、付け外しを残して、次に合わせるときに送る
// - ログインしているときに合わせると、ログインしていないあいだに付けたお気に入りをサーバーの分に足し、送れたら端末の分を空にする
//   （ログアウトすると、端末の分だけが出る）

export const LOCAL_KEY = 'portal.favorites';
export const ACCOUNT_KEY = 'portal.favorites.account';

const sameUser = (a, b) => Boolean(a) && Boolean(b) && a.toLowerCase() === b.toLowerCase();
const isGameList = (value) => Array.isArray(value) && value.every((game) => typeof game === 'string');

// 重なりを除いて名前の順にする（サーバーの normalizeFavorites と同じ並び）
export const mergeFavorites = (...lists) => [...new Set(lists.flat())].sort();

// 一覧に付け外しを当てる
const applyChanges = (games, changes) => mergeFavorites(
    games.filter((game) => changes[game] !== false),
    Object.keys(changes).filter((game) => changes[game] === true)
);
const addedChanges = (games) => Object.fromEntries(games.map((game) => [game, true]));

// storage は localStorage の形、fetchImpl は fetch の形。user・url は今の名前と記録の API の場所を返す関数（url が null なら端末だけ）
export function createFavorites({ storage, fetchImpl, user = () => '', url = () => null }) {
    const read = (key, fallback) => {
        try {
            const value = JSON.parse(storage?.getItem(key) ?? 'null');
            return value ?? fallback;
        } catch {
            return fallback;
        }
    };
    const write = (key, value) => {
        try {
            if (value === null) storage?.removeItem(key);
            else storage?.setItem(key, JSON.stringify(value));
        } catch {
            // 保存できなくても、この画面のあいだは使える
        }
    };
    const readLocal = () => {
        const games = read(LOCAL_KEY, []);
        return isGameList(games) ? games : [];
    };
    const writeLocal = (games) => write(LOCAL_KEY, games.length > 0 ? mergeFavorites(games) : null);
    // ログインしている人の写し（別の人のものなら null）
    // 前の形 { name, games, dirty } の dirty は、付けたものとして読む（古い写しで、サーバーの分を消さない）
    const readAccount = (name) => {
        const account = read(ACCOUNT_KEY, null);
        if (!account || !sameUser(account.name, name) || !isGameList(account.games)) return null;
        const changes = account.changes ?? (account.dirty ? addedChanges(account.games) : {});
        return { name, games: account.games, changes };
    };
    const writeAccount = (name, games, changes) => write(ACCOUNT_KEY, { name, games: mergeFavorites(games), changes });

    const listeners = new Set();
    const notify = () => listeners.forEach((listener) => listener());
    // サーバーに置くのは、ログインしていて、記録の API があるときだけ
    const accountName = () => (url() && typeof fetchImpl === 'function' ? user() : '') || '';

    const list = () => {
        const name = accountName();
        if (!name) return mergeFavorites(readLocal());
        const account = readAccount(name);
        return mergeFavorites(applyChanges(account?.games ?? [], account?.changes ?? {}), readLocal());
    };

    const send = async (name, games) => {
        const response = await fetchImpl(`${url()}/favorites`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, games })
        });
        if (!response.ok) throw new Error(`PUT /favorites ${response.status}`);
        const body = await response.json();
        return isGameList(body?.games) ? body.games : games;
    };

    // 送受信は1つずつ（同時に押しても、後の変更が前の変更で上書きされないように）
    let queue = Promise.resolve();
    const serial = (task) => {
        queue = queue.then(task, task);
        return queue;
    };

    // サーバーと合わせる。うまくいけば true
    const sync = () => serial(async () => {
        const name = accountName();
        if (!name) {
            notify();
            return true;
        }
        try {
            const response = await fetchImpl(`${url()}/favorites?name=${encodeURIComponent(name)}`);
            if (!response.ok) throw new Error(`GET /favorites ${response.status}`);
            const body = await response.json();
            if (!isGameList(body?.games)) throw new Error('GET /favorites の形が違います');
            // 読んでいるあいだに名前が変わったら、やめる
            if (!sameUser(accountName(), name)) return false;
            // 付け外しは、読み終えてから取り出す（読んでいるあいだに押した分も入る）
            const sent = readAccount(name)?.changes ?? {};
            const local = readLocal();
            const server = mergeFavorites(body.games);
            let games = mergeFavorites(applyChanges(server, sent), local);
            if (games.join() !== server.join()) games = await send(name, games);
            // 端末の写しが別の人のものに変わっていたら、触らない
            const stored = read(ACCOUNT_KEY, null);
            if (!stored || sameUser(stored.name, name)) {
                // 送っているあいだに押し直した分は残す（次の sync が送る）
                const rest = Object.entries(readAccount(name)?.changes ?? {}).filter(([game, on]) => sent[game] !== on);
                writeAccount(name, games, Object.fromEntries(rest));
            }
            if (sameUser(accountName(), name)) writeLocal(readLocal().filter((game) => !local.includes(game)));
            return true;
        } catch {
            return false;
        } finally {
            notify();
        }
    });

    // お気に入りを付け外しする。付けたら true
    const toggle = (game) => {
        const added = !list().includes(game);
        const name = accountName();
        if (name) {
            const account = readAccount(name);
            writeAccount(name, account?.games ?? [], { ...account?.changes, ...addedChanges(readLocal()), [game]: added });
            writeLocal([]);
            notify();
            sync();
        } else {
            const current = readLocal();
            writeLocal(added ? [...current, game] : current.filter((g) => g !== game));
            notify();
        }
        return added;
    };

    return {
        list,
        has: (game) => list().includes(game),
        toggle,
        sync,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        }
    };
}
