// 要望・不具合のページ（_site/feedback/）を作る（scripts/build-site.mjs から呼ぶ）。docs/feedback.md
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { escapeHtml } from '../portal/html.js';

const here = dirname(fileURLToPath(import.meta.url));

// 記録の API の URL は、リポジトリ直下の online-url.js の DEPLOYED_STATS_URL が正（node scripts/set-online-url.mjs --stats）。
// online-url.js は export を持たない普通のスクリプトなので、空の場所で実行して値を読む
export function readStatsUrl(file = join(here, '..', '..', 'online-url.js')) {
    const scope = {};
    runInNewContext(readFileSync(file, 'utf8'), scope);
    return scope.DEPLOYED_STATS_URL ?? '';
}

// games: [{ game, name }]。?game=<名前> で開いたとき、client.js がその名前を「このゲーム（ゲーム名）」に使う（#131。ゲームを選ぶ欄は置かない）
export function feedbackPageHtml({ apiUrl = readStatsUrl(), games = [] } = {}) {
    const gameNames = JSON.stringify(Object.fromEntries(games.map(({ game, name }) => [game, name])));
    return `<!DOCTYPE html>
<html lang="ja" data-api="${escapeHtml(apiUrl)}" data-games="${escapeHtml(gameNames)}">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <meta name="color-scheme" content="light dark">
    <title>要望・不具合を送る - あそびば</title>
    <script>if (/[?&]embed=1(&|$)/.test(location.search)) document.documentElement.classList.add('embed');</script>
    <link rel="icon" href="../favicon.svg" type="image/svg+xml">
    <link rel="icon" href="../favicon.png" type="image/png" sizes="64x64">
    <style>
        :root { --bg: #f5f6f8; --card: #fff; --fg: #1d2026; --muted: #5d6572; --line: #cfd4dc; --accent: #2457c5; --on-accent: #fff; --ok: #1b7a3a; --error: #b3261e; }
        @media (prefers-color-scheme: dark) { :root { --bg: #14171c; --card: #1e232b; --fg: #e8eaee; --muted: #a0a8b5; --line: #3a4250; --accent: #7aa2ff; --on-accent: #0c1220; --ok: #6fd391; --error: #ff8a80; } }
        * { box-sizing: border-box; }
        body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.6 system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif; }
        main { max-width: 640px; margin: 0 auto; padding: 16px; }
        h1 { margin: 8px 0 4px; font-size: 1.4rem; }
        p, .note { margin: 0 0 12px; }
        .note { font-size: 0.85rem; color: var(--muted); }
        form { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 16px; display: grid; gap: 16px; }
        label, legend { display: block; font-weight: 600; font-size: 0.95rem; }
        fieldset { border: 0; margin: 0; padding: 0; }
        .req { color: var(--error); font-weight: 400; font-size: 0.8rem; }
        .count { float: right; font-weight: 400; font-size: 0.75rem; color: var(--muted); }
        input[type=text], textarea { width: 100%; margin-top: 4px; font: inherit; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: inherit; }
        textarea { min-height: 9em; resize: vertical; }
        input:focus-visible, textarea:focus-visible, button:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        .kinds { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
        .kinds label { display: inline-flex; align-items: center; gap: 6px; font-weight: 400; min-height: 44px; padding: 0 14px; border: 1px solid var(--line); border-radius: 999px; cursor: pointer; }
        .kinds input { margin: 0; width: 18px; height: 18px; }
        fieldset[hidden] { display: none; }
        .trap { position: absolute; left: -10000px; width: 1px; height: 1px; overflow: hidden; }
        .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
        button { font: inherit; font-weight: 600; min-height: 44px; padding: 0 24px; border-radius: 10px; border: 1px solid var(--accent); background: var(--accent); color: var(--on-accent); cursor: pointer; }
        button:disabled { opacity: 0.6; cursor: default; }
        #status { min-height: 1.6em; margin: 0; font-size: 0.95rem; }
        #status.ok { color: var(--ok); } #status.error { color: var(--error); }
        .links { margin-top: 16px; font-size: 0.9rem; }
        a { color: var(--accent); }
        /* ゲームの上のダイアログ（iframe）に入れるとき（?embed=1。packages/pwa の openFeedback）：見出しと戻るリンクを省く */
        html.embed h1, html.embed .links { display: none; }
        html.embed main { padding: 12px; }
    </style>
</head>
<body>
    <main>
        <h1>要望・不具合を送る</h1>
        <p class="note">送った内容は公開されます。名前など、公開したくないことは書かないでください。</p>
        <form id="feedback-form" novalidate>
            <fieldset id="scope" hidden>
                <legend>対象</legend>
                <div class="kinds">
                    <label><input type="radio" name="scope" value="game" checked> <span id="scope-game">このゲーム</span></label>
                    <label><input type="radio" name="scope" value="general"> 全般</label>
                </div>
            </fieldset>
            <fieldset>
                <legend>種別</legend>
                <div class="kinds">
                    <label><input type="radio" name="kind" value="bug"> 不具合</label>
                    <label><input type="radio" name="kind" value="request" checked> 要望</label>
                    <label><input type="radio" name="kind" value="other"> その他</label>
                </div>
            </fieldset>
            <div>
                <label for="title">タイトル <span class="req">必須</span><span class="count" id="title-count"></span></label>
                <input type="text" id="title" name="title" maxlength="100" autocomplete="off" enterkeyhint="next">
            </div>
            <div>
                <label for="body">くわしく<span class="count" id="body-count"></span></label>
                <textarea id="body" name="body" maxlength="4000" placeholder="何をしたら、どうなりましたか（不具合）／どうなってほしいですか（要望）。機種や、使っているブラウザも書くと助かります"></textarea>
            </div>
            <div class="trap" aria-hidden="true">
                <label for="website">このままにしてください</label>
                <input type="text" id="website" name="website" tabindex="-1" autocomplete="off">
            </div>
            <div class="actions">
                <button type="submit" id="send">送る</button>
                <p id="status" role="status" aria-live="polite"></p>
            </div>
        </form>
        <p class="links"><a id="back" href="../">ゲームの一覧にもどる</a></p>
    </main>
    <script type="module" src="client.js"></script>
</body>
</html>
`;
}

export function writeFeedbackPage(site, options) {
    const dir = join(site, 'feedback');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), feedbackPageHtml(options));
    cpSync(join(here, 'client.js'), join(dir, 'client.js'));
}
