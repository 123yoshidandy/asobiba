// packages/storage 1.5.0 からコピーしたファイル。ここでは直さず、packages/storage で直してから同期する
/**
 * localStorage の読み書き（使えない環境でも落ちない小さな関数）。
 * プライベートモード・容量いっぱい・保存の禁止などで localStorage が例外を投げても、壊れた JSON が入っていても、
 * 例外を外に出さず、保存されていないものとして動く（保存できなくても遊べる）。
 *
 * 保存の名前（キー）は、呼ぶ側が決める。保存済みの値が読めなくなるので、既存のゲームでは変えない。
 */

// localStorage を取り出す（アクセスするだけで例外になる環境もあるので、呼ぶたびに try の中で見る）
const storage = () => globalThis.localStorage;

// JSON を読む。キーがない・JSON が壊れている・localStorage が使えないときは fallback（既定は null）
export function loadJson(key, fallback = null) {
    try {
        const raw = storage().getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
    } catch {
        return fallback;
    }
}

// JSON にして書く。書けたら true、書けなかったら false（例外は出さない）
export function saveJson(key, value) {
    try {
        storage().setItem(key, JSON.stringify(value));
        return true;
    } catch {
        return false;
    }
}

// 文字列のまま読む。キーがない・使えないときは fallback
export function loadText(key, fallback = null) {
    try {
        const raw = storage().getItem(key);
        return raw === null ? fallback : raw;
    } catch {
        return fallback;
    }
}

// 文字列のまま書く（String に直さない）。書けたら true
export function saveText(key, value) {
    try {
        storage().setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

// 消す。消せたら true（キーがなくても true）、使えなければ false
export function removeItem(key) {
    try {
        storage().removeItem(key);
        return true;
    } catch {
        return false;
    }
}

// 対局を始めたときの設定の控えを書く（結果の「もう一度」を同じ設定で始めるため）。書けなければ鍵を消す（古い控えを残さない）
export function saveStartSettings(key, settings) {
    if (saveJson(key, settings)) return true;
    removeItem(key);
    return false;
}

// 始めた設定の控えを読む。ない・壊れている・localStorage が使えないときは null
export function loadStartSettings(key) {
    const saved = loadJson(key, null);
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : null;
}

// 「続きから」の保存の形（players・options・commands の配列）。ほとんどのゲームの保存はこの形なので、validate の既定にする
export const hasReplayShape = (saved) => Boolean(saved?.players) && Boolean(saved.options) && Array.isArray(saved.commands);

// ゲームが終わっているか（isOver() が関数のゲームと、プロパティのゲームの両方に合わせる）
const gameIsOver = (game) => (typeof game.isOver === 'function' ? game.isOver() : Boolean(game.isOver));

// 再生できない保存を <key>.broken へ移す（1世代だけ。調べる手がかりにする）。
// 先に元の鍵を空けるので、容量がいっぱいでも移せる。それでも書けなければ、元の鍵に戻す（保存を失わない）
function setAside(key) {
    const raw = loadText(key);
    if (raw === null || !removeItem(key)) return;
    if (!saveText(`${key}.broken`, raw)) saveText(key, raw);
}

/**
 * 「続きから」の保存の置き場（1つのキーに1つのゲーム）を作る。
 *   const slot = createSaveSlot(SAVE_KEY, { replay: (s) => Game.replay(s.players, s.options, s.commands) });
 *   slot.load()           保存を読む。形が合わない・保存がない・保存が使えないときは null。
 *                         replay を渡していれば、保存を実際に再生してみて、再生できなければ保存を <key>.broken へ移して null を返す
 *                         （壊れた保存で「続きから」を押しても落ちず、ボタンも出ない）
 *   slot.peek()           load() と同じだが、再生しない（形の確かめだけ）。タイトルで「続きから」を出すか決めるときに使い、
 *                         押されたら load() する（null なら再生できない保存なので、タイトルを描き直す）
 *   slot.save(game, extra) 終わっていれば保存を消し、途中なら persist(game) に extra を足して書く。保存が使えなくても例外は出さない
 *                         書けなければ鍵を消してもう一度書き、だめなら消したままにする（古い局面から再開させない）
 *   slot.clear()          保存を消す
 * 形が合わないだけの保存（再生はまだ試していないもの）は消さない。
 *
 * options:
 *   validate(saved)  形の確かめ（真で通る）。既定は hasReplayShape。例外を投げたら null と同じ
 *   replay(saved)    再生を試す関数。例外を投げたら再生できない保存。戻り値は使わない（なければ再生は試さない）
 *   isOver(game)     終わっているか。既定は game.isOver()（プロパティでも可）
 *   persist(game)    保存する中身。既定は game.persist()
 */
export function createSaveSlot(key, { validate = hasReplayShape, replay, isOver = gameIsOver, persist = (game) => game.persist() } = {}) {
    const peek = () => {
        try {
            const saved = loadJson(key, null);
            return validate(saved) ? saved : null;
        } catch {
            return null;
        }
    };
    return {
        peek,
        load() {
            const saved = peek();
            if (saved !== null && replay) {
                try {
                    replay(saved);
                } catch {
                    setAside(key);
                    return null;
                }
            }
            return saved;
        },
        save(game, extra = {}) {
            try {
                if (isOver(game)) {
                    removeItem(key);
                    return;
                }
                const data = { ...persist(game), ...extra };
                if (!saveJson(key, data)) {
                    removeItem(key);
                    saveJson(key, data);
                }
            } catch { /* 保存できない環境でも遊べるようにする */ }
        },
        clear() {
            removeItem(key);
        }
    };
}

/**
 * 「続きから」を押したのに読み込めなかった（load() が null の）ときの知らせ。画面の下に数秒だけ出す。
 * 呼ぶ側は、このあとタイトルを描き直す（再生できない保存はよけてあるので、「続きから」は消え、新しく始められる）。
 */
export function notifyBrokenSave(message = '続きのデータを読み込めませんでした。新しく始めてください') {
    const body = globalThis.document?.body;
    if (!body) return;
    const note = globalThis.document.createElement('div');
    note.setAttribute('role', 'alert');
    note.textContent = message;
    Object.assign(note.style, {
        position: 'fixed', left: '50%', bottom: '24px', transform: 'translateX(-50%)', zIndex: '10000',
        width: 'max-content', maxWidth: 'calc(100vw - 32px)', boxSizing: 'border-box', padding: '10px 16px',
        borderRadius: '8px', background: 'rgba(30, 30, 30, 0.92)', color: '#fff', fontSize: '14px', textAlign: 'center'
    });
    body.append(note);
    setTimeout(() => note.remove(), 4000);
}

const START_LABEL = 'やめて新しく？';
const START_GUARD_MS = 450; // 二度押しの勢いの2回目を受け付けない間
const START_WAIT_MS = 4000; // 確かめの表示を戻すまで

// 人が1手でも動かした保存か（CPU だけが動いた対局は、消えても困らないので数えない）。席の分からない記録は、人の手とみなす
export const hasProgress = (saved) => Boolean(saved)
    && (!Array.isArray(saved.commands) || saved.commands.some(entry => !saved.players?.[entry?.playerId ?? entry?.seat]?.isCPU));

/**
 * 開始のボタン。遊びかけ（peek() の保存で、人が動かしたもの）があるときは、2回押すと run する。
 * 1回目でボタンの文が「やめて新しく？」に変わり、4秒たつか、ほかの所を押すと元に戻る。
 * 続けざまの2回目（指やマウス）は無視する。キーボードは event.detail が 0 なので待たせない。
 */
export function guardStart(button, peek, run) {
    const doc = button.ownerDocument;
    let armed = null; // { nodes, until, timer }
    const disarm = () => {
        if (!armed) return;
        clearTimeout(armed.timer);
        doc.removeEventListener('click', outside, true);
        // 待つ間に画面が描き直されて文が変わっていれば、そのままにする
        if (button.textContent === START_LABEL) button.replaceChildren(...armed.nodes);
        armed = null;
    };
    const outside = (event) => { if (!button.contains(event.target)) disarm(); };
    button.addEventListener('click', (event) => {
        if (!armed && hasProgress(peek())) {
            armed = { nodes: [...button.childNodes], until: performance.now() + START_GUARD_MS, timer: setTimeout(disarm, START_WAIT_MS) };
            button.textContent = START_LABEL;
            doc.addEventListener('click', outside, true);
            return;
        }
        if (armed && event.detail > 0 && performance.now() < armed.until) return;
        disarm();
        run();
    });
}
