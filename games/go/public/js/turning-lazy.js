/**
 * 分かれ目の欄（turning-feed.js）を、終局のあと見返すときに読む。使い方は createTurningView と同じ
 */
export function createLazyTurningView(options, { onError } = {}, load = () => import('./turning-feed.js')) {
    let panel = null;
    let loading = null;
    return {
        reset: () => panel?.reset(),
        update(view, status) {
            if (panel) return panel.update(view, status);
            if (!view.over || !status?.reviewing) return;
            loading ??= load().then(({ createTurningView }) => {
                panel = createTurningView(options);
                options.render();
            }).catch((error) => {
                console.error(error);
                onError?.();
            });
        },
        markAt: (ply) => panel?.markAt(ply) ?? null
    };
}
