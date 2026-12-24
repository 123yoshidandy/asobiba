/**
 * 分かれ目の調べを、別のスレッドに任せるためのつなぎ（DOM に依存しない）
 * turning-points.js は1手の点数付けをその場で呼ぶので、次に要る手の点を先に受け取ってから、調べを1つ進める
 */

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
