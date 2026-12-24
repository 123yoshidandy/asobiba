// packages/ui-parts 0.1.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * CPU の手とヒントを決める仕事を Web Worker（cpu-worker.js）に任せる。読んでいる間も、画面の動きが止まらないようにする
 * think は、任せられたら取り消しの関数を返し、決まった手（記録の形。決まらなければ null）を done に渡す
 * Worker が使えないときは null を返すので、呼び出し側がその場で打つ
 */
export function createCpuThread(create = () => new Worker(new URL('./cpu-worker.js', import.meta.url), { type: 'module' })) {
    let worker = null;
    let broken = false;
    let job = null;
    let seq = 0;
    const close = () => {
        job = null;
        worker?.terminate();
        worker = null;
    };
    const finish = (entry) => {
        const done = job?.done;
        job = null;
        done?.(entry);
    };
    const open = () => {
        if (worker || broken) return worker;
        try {
            worker = create();
            worker.addEventListener('message', ({ data }) => {
                if (data?.id === job?.id) finish(data.entry);
            });
            worker.addEventListener('error', (event) => {
                event.preventDefault?.();
                broken = true;
                const pending = job;
                close();
                pending?.done(null);
            });
        } catch {
            broken = true;
            worker = null;
        }
        return worker;
    };
    return {
        think(message, done) {
            if (!open()) return null;
            const id = ++seq;
            try {
                worker.postMessage({ ...message, id });
            } catch (error) {
                console.error(error);
                return null;
            }
            job = { id, done };
            // 読んでいる途中で取り消すときは、Worker ごと止める（次に使うときに作り直す）
            return () => {
                if (job?.id === id) close();
            };
        },
        close
    };
}
