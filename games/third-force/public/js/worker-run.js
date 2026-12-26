/**
 * 1つの仕事を Worker に頼む。Worker がエラーも返事も出さずに始まらないときは、止めて onFail（画面の側で計算する）
 * 合図（{ ready: true }）か返事が1つでも届けば、あとは遅くても打ち切らない
 */

// 遅い端末の最初の読み込み（Worker と読み込むモジュール数本の取得・解析）でも足りる長さ
export const READY_MS = 8000;

/**
 * create は Worker を作る。onData(data, stop) は合図を除く返事、onFail() は Worker が使えないとき（1回だけ）
 * 返り値は stop()。呼んだあとは、何も知らせない
 */
export function runInWorker(create, message, { onData, onFail, ms = READY_MS }) {
    let worker = null;
    let timer = null;
    let stopped = false;
    const stop = () => {
        stopped = true;
        clearTimeout(timer);
        worker?.terminate();
        worker = null;
    };
    const fail = () => {
        if (stopped) return;
        stop();
        onFail();
    };
    try {
        worker = create();
        worker.addEventListener('message', ({ data }) => {
            if (stopped) return;
            clearTimeout(timer);
            if (!data.ready) onData(data, stop);
        });
        worker.addEventListener('error', (event) => { event.preventDefault?.(); fail(); });
        // signal を付けた頼みにだけ合図が返る（合図を知らない前の版の画面に、余計な返事を送らない）
        worker.postMessage({ ...message, signal: true });
        timer = setTimeout(fail, ms);
    } catch {
        fail();
    }
    return stop;
}
