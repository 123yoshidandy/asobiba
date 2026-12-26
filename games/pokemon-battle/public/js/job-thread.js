/**
 * 長い計算を Web Worker で回し、使えなければ画面の側で少しずつ進める
 * steps() は途中経過を yield して結果を返すジェネレーター（経過のない区切りは undefined）。戻り値は、やめる関数
 */

export function startJob({ create, message, steps }, { onProgress, onDone, onError }, schedule = (fn) => setTimeout(fn, 0)) {
    let stopped = false;
    let worker = null;
    const close = () => {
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
        worker = create();
        worker.addEventListener('message', ({ data }) => {
            if (stopped) return;
            if (data.progress) return onProgress(data.progress);
            if (!data.result) return fallback();
            close();
            onDone(data.result);
        });
        worker.addEventListener('error', (event) => {
            event.preventDefault?.();
            fallback();
        });
        worker.postMessage(message);
    } catch {
        fallback();
    }

    return () => {
        stopped = true;
        close();
    };
}
