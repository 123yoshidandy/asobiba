/**
 * 長い計算を Web Worker で回し、使えなければ画面の側で少しずつ進める
 * steps() は途中経過を yield して結果を返すジェネレーター（経過のない区切りは undefined）。戻り値は、やめる関数
 * Worker がエラーも返事も出さずに始まらないことがあるので、合図がなければ画面の側に切り替える
 */

// 最初の合図を待つ時間。遅い端末で、Worker と読み込むファイルを初めて取りに行っても足りる長さにする
export const READY_WAIT_MS = 8000;

const timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) };

export function startJob({ create, message, steps }, { onProgress, onDone, onError }, schedule = (fn) => setTimeout(fn, 0), clock = timers) {
    let stopped = false;
    let worker = null;
    let waiting = null; // 合図を待つ時計
    const unwatch = () => {
        if (waiting !== null) clock.clear(waiting);
        waiting = null;
    };
    const close = () => {
        unwatch();
        worker?.terminate();
        worker = null;
    };

    // 画面の側：区切りごとに、画面に順番を返す
    const here = () => {
        const job = steps();
        const tick = () => {
            if (stopped) return;
            let next;
            try {
                next = job.next();
            } catch (error) {
                console.error(error);
                onError();
                return;
            }
            if (next.done) return onDone(next.value);
            if (next.value) onProgress(next.value);
            schedule(tick);
        };
        schedule(tick);
    };

    const fallback = () => {
        close();
        if (!stopped) here();
    };

    try {
        const made = create();
        worker = made;
        made.addEventListener('message', ({ data }) => {
            if (stopped || worker !== made) return; // 切り替えたあとに届いた返事は使わない
            unwatch(); // 合図のあとは、時間で打ち切らない（1区切りに時間がかかることがある）
            if (data.ready) return;
            if (data.progress) return onProgress(data.progress);
            if (!data.result) return fallback();
            close();
            onDone(data.result);
        });
        made.addEventListener('error', (event) => {
            event.preventDefault?.();
            if (worker === made) fallback();
        });
        // wantsReady：受け取ったらすぐ合図を返してもらう（付けない前の版の画面には、合図を送らせない）
        made.postMessage({ ...message, wantsReady: true });
        waiting = clock.set(() => {
            waiting = null;
            fallback();
        }, READY_WAIT_MS);
    } catch {
        fallback();
    }

    return () => {
        stopped = true;
        close();
    };
}
