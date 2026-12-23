/**
 * 怪物の番の答え（標的・防御）の控え。画面に依存しない
 * 送れなかった答えは「答えた」にしない。返事がないまま状態を取り直したときは、控えを捨てて窓を出し直す
 */

export function createAnswerMemo() {
    let answered = null;
    return {
        has: (key) => answered === key,
        // run は答えを送る。送れたら true を返す
        send(key, run) {
            answered = key;
            const ok = run();
            if (!ok) answered = null;
            return ok;
        },
        forget() { answered = null; }
    };
}
