// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * 分かれ目の調べを画面につなぐ
 * turning-points.js は1手の点数付けをその場で呼ぶので、別のスレッド（turning-worker.js）で次に要る手の点を先に受け取ってから、調べを1つ進める
 * 見返しの局面は review-kit の見返しから取り出す（手数は moveNumber か ply）
 */

import { createTurningPoints, framesOf } from './turning-points.js';
import { judgeAt, turningInfo, describe, unsupported, THRESHOLD } from './turning-judge.js';

export function createTurningFeed(compute, { delay = 16 } = {}) {
    let results = new Map();   // 手数 → 点数付けの結果
    let steps = [];
    return {
        use(next) {
            steps = next;
            return next;
        },
        judge: (from) => results.get(from.ply) ?? null,
        schedule(fn) {
            const handle = { off: false };
            const current = results;
            const run = () => setTimeout(() => { if (!handle.off && current === results) fn(); }, delay);
            const step = steps.find((s, i) => steps[i + 1]?.ply === s.ply + 1 && !current.has(s.ply));
            if (!step) run();
            else {
                const done = (value) => {
                    current.set(step.ply, value);
                    run();
                };
                compute(step.ply).then(done, () => done(null));
            }
            return handle;
        },
        cancel(handle) {
            handle.off = true;
        },
        // 別の対局・待った
        reset() {
            results = new Map();
            steps = [];
        }
    };
}

// 点数付けを Web Worker で行う。使えなければ、その場で計算する
function createWorkerJudge() {
    let worker = null;
    let seq = 0;
    const pending = new Map();
    const local = (job) => {
        try {
            job.resolve(judgeAt(job.turning));
        } catch (error) {
            job.reject(error);
        }
    };
    const start = () => {
        try {
            worker = new Worker(new URL('./turning-worker.js', import.meta.url), { type: 'module' });
        } catch {
            return;
        }
        worker.addEventListener('message', (event) => {
            const { id, result, error } = event.data ?? {};
            const job = pending.get(id);
            if (!job) return;
            pending.delete(id);
            if (error) local(job);
            else job.resolve(result);
        });
        worker.addEventListener('error', (event) => {
            event.preventDefault?.();
            worker = null;
            const jobs = [...pending.values()];
            pending.clear();
            jobs.forEach(local);
        });
    };
    return (turning) => new Promise((resolve, reject) => {
        const job = { turning, resolve, reject };
        if (seq === 0) start();
        const id = ++seq;
        if (!worker) return void setTimeout(() => local(job), 30);
        pending.set(id, job);
        worker.postMessage({ id, turning });
    });
}

/**
 * 画面の分かれ目の欄
 * review：review-kit の見返し。root：欄を置く要素。fill()：はじめの方の局面を作り直す関数（なければ null）
 * step(delta)：画面の見返しを進める（0 は描き直すだけ）。render()：画面を描き直す
 */
export function createTurningView({ review, root, fill, step, render }) {
    let frames = null;
    let over = null;    // 終局のビュー
    const judgeInWorker = createWorkerJudge();
    const feed = createTurningFeed((ply) => {
        const i = frames.findIndex(frame => frame.ply === ply);
        const info = turningInfo(frames[i], frames[i + 1]);
        return info ? judgeInWorker(info) : Promise.resolve(null);
    });
    // framesOf は ply を見るので、手数を ply にそろえて渡す
    const numbered = {
        status: (view, canFill) => review.status(view, canFill),
        step: (delta, filler) => review.step(delta, filler),
        apply: (view) => {
            const frame = review.apply(view);
            return { ...frame, ply: frame.moveNumber ?? frame.ply };
        }
    };
    const panel = createTurningPoints({
        root,
        judge: feed.judge,
        schedule: feed.schedule,
        cancel: feed.cancel,
        threshold: THRESHOLD,
        describe,
        jump(index) {
            if (!frames?.[index] || !over) return;
            review.step(-1e9, fill());
            for (let i = 0; i < index; i++) review.step(1);
            step(0);
        },
        onDone: render
    });
    const reset = () => {
        frames = null;
        over = null;
        panel.reset();
        feed.reset();
    };
    return {
        reset,
        // 描くたびに呼ぶ。見返している間だけ欄を出して調べる
        update(view, status) {
            if (!view.over) {
                if (over) reset();
                return;
            }
            over = view;
            if (!status?.reviewing) return panel.hide();
            const note = unsupported(view);
            if (note) return panel.show({ note });
            frames ??= framesOf(numbered, view, fill());
            const at = Math.max(0, frames.findIndex(frame => frame.ply === status.ply));
            panel.show({ load: () => feed.use(frames), at });
        },
        // その手数の局面が分かれ目の手の前なら、その印
        markAt: (ply) => (over ? panel.markAt(ply) : null)
    };
}
