// GitHub Pages に載せるファイルを _site/ に集める
// - 各ゲームの公開するファイル（public/ の中身）を _site/<名前>/ に写す
// - ゲームの一覧の入口のページ _site/index.html を、各ゲームの manifest と portal の情報（scripts/portal/metadata.mjs）から作る。
//   検索・絞り込みの JS は scripts/portal/ から _site/portal/ に写す
//   札の詳しい表示と検索で使う説明の文（各ゲームの manifest の description）は、_site/portal/descriptions.json に分ける（scripts/portal/info.js が使うときに読む）
//   ログイン（名前だけ）と「自分の記録」の JS（scripts/portal/stats.js）も写し、netplay-kit の user-stats.js を横に置く（docs/user-stats.md）
//   「記録」のダイアログの「履歴」タブ（月→日→1回ずつ。scripts/portal/history.js・history-view.js）も写す
//   「いま立っている部屋」（全ゲームの待っている部屋。scripts/portal/rooms.js）も写す。部屋ができたときの音・通知（rooms-alert.js・room-notify-sw.js）も同じ
//   お気に入り（カードの ☆ と「★ お気に入り」の絞り込み。scripts/portal/favorites.js）も写す
//   「最近遊んだゲーム」（端末に残した、開いた時刻。scripts/portal/recent.js）と「よく遊んでいるゲーム」（記録の回数の順。同じファイル）も写す
//   右上の歯車の「設定」ダイアログ（ログイン・横並びの欄の表示・サウンドの初期値。scripts/portal/settings.js・settings-model.js）も写す
//   設定の下の「記録の引っ越し」（端末の保存のファイルへの書き出しと読み込み。scripts/portal/backup.js・backup-view.js）も写す
//   一覧の標準の並びは、名前の読みの順（filter.js の compareByReading。フォルダ名の順ではない）
// - オンライン対戦の接続先 online-url.js（リポジトリの直下。全ゲームで1か所）を、_site の直下に写す。各ゲームは js/netplay/netplay-lobby.js の loadDeployedServerUrl で読む
// - service worker が先に読むファイルが、写した先にすべてあるかを確かめる
// 使い方: node scripts/build-site.mjs
import { readdirSync, readFileSync, writeFileSync, existsSync, rmSync, mkdirSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GENRES, NON_BOARD_GENRE, gameMetadata, subgenresOf } from './portal/metadata.mjs';
import { playersText, minutesText } from './portal/card-info.js';
import {
    PLAYER_MIN, MANY_PLAYERS, timeLevels, weightLevels,
    normalize, compareByReading, hasReading, searchKeywords, SUBGENRE_GROUPS
} from './portal/filter.js';
import { preloadPage } from './lib/module-preload.mjs';
import { stripDirs } from './lib/strip-comments.mjs';
import { writeFeedbackPage } from './feedback/page.mjs';
import { injectVariantOpener, variantChoices } from './portal/variant-choices.mjs';
import { listGames, publicDirOf } from './lib/games.mjs';
import { readPrecache } from '../packages/pwa/tools/precache.mjs';
import { escapeHtml } from './portal/html.js';
import { loadAdded } from './portal/added.mjs';
import { storagePrefixes } from './standards/rules.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const gamesDir = join(root, 'games');
const site = join(root, '_site');
const PORTAL_DIR = 'portal';


rmSync(site, { recursive: true, force: true });
mkdirSync(site, { recursive: true });

const games = listGames(gamesDir);
const entries = [];
const errors = [];
const missing = [];

if (!existsSync(join(root, 'online-url.js'))) errors.push('online-url.js（オンライン対戦の接続先）がリポジトリの直下にない');
if (games.includes(PORTAL_DIR)) errors.push(`ゲームの名前「${PORTAL_DIR}」は、入口のページの JS の置き場と重なる`);

for (const game of games) {
    const target = join(site, game);
    cpSync(publicDirOf(gamesDir, game), target, { recursive: true });

    const sw = existsSync(join(target, 'sw.js')) ? readFileSync(join(target, 'sw.js'), 'utf8') : '';
    const precache = readPrecache(sw);
    if (sw && !precache) errors.push(`${game}: sw.js の PRECACHE が読めない`);
    for (const file of precache ?? []) {
        if (file !== './' && !existsSync(join(target, file))) errors.push(`${game}: sw.js が先に読む ${file} がない`);
    }

    const manifest = JSON.parse(readFileSync(join(target, 'manifest.webmanifest'), 'utf8'));
    const icon = manifest.icons.find((i) => i.sizes === '192x192') ?? manifest.icons[0];
    // 情報が足りないゲームも一覧には出す（足りないことは check-games.mjs が知らせる）
    const meta = gameMetadata(gamesDir, game);
    if (meta.errors.length > 0) missing.push(game);
    // 一覧の検索から遊び方を選んで開けるように、写した index.html にだけ部品を足す（scripts/portal/variant-open.js）
    if (meta.variants.length > 0) {
        const page = join(target, 'index.html');
        writeFileSync(page, injectVariantOpener(readFileSync(page, 'utf8'), game, meta.variants));
    }
    // 遊び方のうち、選んで開けないもの（一覧ではリンクにせず、文字で出す）
    const openable = meta.variants.length > 0 ? variantChoices(game, meta.variants, readFileSync(join(target, 'index.html'), 'utf8')) : {};
    const textOnly = meta.variants.filter((variant) => !Object.hasOwn(openable, variant));
    entries.push({
        textOnly,
        game,
        name: manifest.name,
        shortName: manifest.short_name ?? '',
        description: manifest.description ?? '',
        subs: subgenresOf(game),
        icon: icon ? `${game}/${icon.src}` : '',
        color: manifest.theme_color ?? '#333',
        ...meta
    });
}

// 一覧の標準の並びは、画面に出る名前の読みの順（フォルダ名は英語なので、そのままだと画面の名前と順が合わない）
entries.sort(compareByReading);

if (errors.length > 0) {
    console.error(errors.join('\n'));
    process.exit(1);
}

cpSync(join(root, 'online-url.js'), join(site, 'online-url.js'));
mkdirSync(join(site, PORTAL_DIR));
// 手書きの一覧だと足し忘れで公開先が 404 になるので、scripts/portal/ の JS を全部写す
for (const file of readdirSync(join(root, 'scripts', 'portal')).filter((name) => name.endsWith('.js'))) cpSync(join(root, 'scripts', 'portal', file), join(site, PORTAL_DIR, file));
// ログインと「自分の記録」は、ゲームと同じ netplay-kit の画面側の部品を使う（docs/user-stats.md）
// user-stats.js は netplay-client.mjs（→ netplay-client.js）を import するので、3つとも横に置く（足し忘れると、設定の歯車・ログイン・記録の JS が読めず、ボタンが効かない）
// 要望のダイアログ（a.feedback-link を押すと、画面を移らずに ../feedback/?embed=1 を開く。ゲームと同じ packages/pwa の pwa.js。#127）
cpSync(join(root, 'packages', 'pwa', 'src', 'pwa.js'), join(site, PORTAL_DIR, 'pwa.js'));
for (const file of ['user-stats.js', 'netplay-client.mjs', 'netplay-client.js']) cpSync(join(root, 'packages', 'netplay-kit', 'client', file), join(site, PORTAL_DIR, file));

// 追加日（git の履歴から作った scripts/portal/added.json。ビルドでは git を呼ばない。ないゲームは新着順の最後。「新着」の印は出さない（#128））
const added = loadAdded();
// 遊ぶ時間は、全ゲームを短い順に5つの段階に分ける（具体的な分数ではなく、短い〜長い。重ならない）
// 細かい値（ゲーム同士を比べて付けた難しさの度合いと所要時間の見積もり。scripts/portal/rank.json。ないゲームは粗い値の真ん中）
const rank = JSON.parse(readFileSync(new URL('./portal/rank.json', import.meta.url), 'utf8'));
const { levels: timeLevelList, levelOf, rankOf: timeRankOf, valueOf: timeValueOf, total: timeTotal } = timeLevels(entries.map((e) => ({ game: e.game, minutes: e.minutes, fine: rank[e.game]?.minutes })));
const { levels: weightLevelList, levelOf: weightLevelOf, rankOf: weightRankOf, total: weightTotal } = weightLevels(entries.map((e) => ({ game: e.game, weight: e.weight, fine: rank[e.game]?.difficulty })));
const cards = entries.map(({ game, name, shortName, icon, color, players, original, aliases, genres, subs, variants, textOnly, minutes, weight, online }) => {
    // 名前・短い名前・原題・読み・フォルダ名を、区切り文字でつないで1つにする（語をまたいで当たらないように）
    const search = [name, shortName, original, ...aliases, game].map(normalize).join('/');
    const names = [name, shortName].filter(Boolean).map(normalize).join('/');
    const keywords = searchKeywords({ genres, subs, players, minutes, weight, online });
    // 札の名前の下の、人数と時間の目安（幅が足りなければ、人数と時間の間で折る）
    const meta = [playersText(players), minutesText(minutes)].filter(Boolean);
    const metaHtml = meta.map((part, i) => `<span>${escapeHtml(part)}${i < meta.length - 1 ? '・' : ''}</span>`).join('');
    return `            <li data-game="${escapeHtml(game)}" data-search="${escapeHtml(search)}" data-name="${escapeHtml(names)}" data-keywords="${escapeHtml(keywords)}" data-players="${players.join(' ')}" data-genres="${escapeHtml(genres.join('|'))}"${subs.length > 0 ? ` data-subs="${escapeHtml(subs.join('|'))}"` : ''}${online ? ' data-online="1"' : ''} data-variants="${escapeHtml(variants.join('|'))}"${textOnly.length > 0 ? ` data-text-only="${escapeHtml(textOnly.join('|'))}"` : ''} data-minutes="${minutes ? minutes.join(' ') : ''}" data-time-level="${levelOf.get(game) ?? ''}" data-time-rank="${timeRankOf.get(game) ?? ''}" data-time-value="${timeValueOf.has(game) ? Math.round(timeValueOf.get(game)) : ''}" data-weight-level="${weightLevelOf.get(game) ?? ''}" data-weight-rank="${weightRankOf.get(game) ?? ''}" data-weight="${weight ?? ''}" data-added="${added[game] ?? ''}"><a href="${game}/" style="--color: ${escapeHtml(color)}">
                ${icon ? `<img src="${escapeHtml(icon)}" alt="" width="72" height="72" loading="lazy">` : ''}
                <span class="name">${escapeHtml(name)}</span>
                <span class="meta">${metaHtml}</span>
                <span class="mine" hidden></span>
            </a><div class="hit" hidden></div><button type="button" class="fav" data-fav="${escapeHtml(game)}" aria-pressed="false" aria-label="${escapeHtml(name)} をお気に入りにする" hidden>☆</button></li>`;
}).join('\n');

// 説明の文は HTML に入れず、別のファイルにする（画面側は textContent で入れる）
writeFileSync(join(site, PORTAL_DIR, 'descriptions.json'), JSON.stringify(Object.fromEntries(entries.map(({ game, description }) => [game, description]))) + '\n');

// 「記録の引っ越し」（scripts/portal/backup.js）が、このサイトの保存を見分けるための、保存の名前の頭。ゲームの名前と、各ゲームの JS にある頭
const sources = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return ['netplay', 'sound', 'motion'].includes(entry.name) ? [] : sources(join(dir, entry.name));
    return /\.(js|html)$/.test(entry.name) ? [readFileSync(join(dir, entry.name), 'utf8')] : [];
});
const backupPrefixes = [...new Set(games.flatMap((game) => [game, ...sources(publicDirOf(gamesDir, game)).flatMap((text) => [...storagePrefixes(text)])]))].sort();

// 設定の歯車の絵（自作）。8つの歯と、まんなかの穴（evenodd で抜く）
const gearPath = (() => {
    const teeth = 8;
    const points = [];
    for (let i = 0; i < teeth; i++) {
        const base = (i / teeth) * Math.PI * 2;
        const step = (Math.PI * 2) / teeth;
        // 歯の根もと → 歯の先（少しすぼめる）→ 根もと
        for (const [offset, radius] of [[0.06, 7.4], [0.2, 10.2], [0.5 - 0.2, 10.2], [0.5 - 0.06, 7.4]]) {
            const angle = base + step * offset - Math.PI / 2;
            points.push([12 + radius * Math.cos(angle), 12 + radius * Math.sin(angle)]);
        }
    }
    const outline = `M${points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`;
    return `${outline}M12 8.6a3.4 3.4 0 1 0 0 6.8a3.4 3.4 0 1 0 0-6.8Z`;
})();

const chip = (key, value, label, title = '') => `<button type="button" data-key="${key}" data-value="${escapeHtml(value)}" aria-pressed="false"${title ? ` title="${escapeHtml(title)}"` : ''}>${escapeHtml(label)}</button>`;
const group = (id, label, buttons) => `                <div class="group" role="group" aria-labelledby="${id}">
                    <span class="label" id="${id}">${label}</span>
                    <div class="chips">
                        ${buttons.join('\n                        ')}
                    </div>
                </div>`;
// 範囲のシークバー（2つの摘み。page.js が値・目安の文字・色の帯を入れる）。levels は段階ごとの本数（古い URL を順位の範囲に読み替えるのに使う）
const rangeGroup = (id, key, label, min, max, ends, levels = []) => `                <div class="group" role="group" aria-labelledby="${id}">
                    <span class="label" id="${id}">${label}</span>
                    <div class="range" data-range="${key}" data-min="${min}" data-max="${max}"${levels.length ? ` data-levels="${levels.map((l) => l.count).join(' ')}"` : ''}>
                        <div class="range-track">
                            <span class="range-fill" aria-hidden="true"></span>
                            <input type="range" data-thumb="lo" min="${min}" max="${max}" step="1" value="${min}" aria-label="${label}の下限（${ends[0]}側）">
                            <input type="range" data-thumb="hi" min="${min}" max="${max}" step="1" value="${max}" aria-label="${label}の上限（${ends[1]}側）">
                        </div>
                        <div class="range-ends"><span>${ends[0]}</span><output class="range-readout" aria-live="polite"></output><span>${ends[1]}</span></div>
                    </div>
                </div>`;
// 時間と難しさのシークバーは、全ゲームを短い順・かんたんな順に並べた順位（0 始まり）の範囲。人数は人数そのもの
const usedGenres = GENRES.filter((genre) => genre !== NON_BOARD_GENRE && entries.some((e) => e.genres.includes(genre)));

const filters = [
    rangeGroup('label-players', 'players', '人数<small>（CPU も含む）</small>', PLAYER_MIN, MANY_PLAYERS, ['1人', `${MANY_PLAYERS}人以上`]),
    rangeGroup('label-time', 'time', '遊ぶ時間', 0, Math.max(0, timeTotal - 1), ['短い', '長い'], timeLevelList),
    rangeGroup('label-weight', 'weight', '難しさ', 0, Math.max(0, weightTotal - 1), ['かんたん', 'むずかしい'], weightLevelList),
    group('label-genre', 'ジャンル<small>（2回押すと除外）</small>', [chip('genre', '', 'すべて'), ...usedGenres.map((g) => chip('genre', g, g))]),
    // ジャンルの下の分類（親のジャンルを選んだときだけ page.js が出す）
    group('label-sub', '細かい分類', SUBGENRE_GROUPS.flatMap(({ subs }) => subs.map((s) => chip('sub', s, s).replace('<button ', '<button hidden ')))).replace('<div class="group"', '<div class="group" id="sub-group" hidden'),
    // 並べる順は条件ではない（本数や「解除」には数えない）
    group('label-sort', '並び', [chip('sort', '', '標準'), chip('sort', 'time', '短い順'), chip('sort', 'weight', 'かんたん順'), chip('sort', 'new', '新着順')])
].join('\n');

// 入口の script がたどって import する JS を先に読み始める（import を1段ずつ読むと往復が重なり、検索欄が出るのが遅くなる）
// history.js は「記録」を開いたときに stats.js が読むので、入れない
function modulePreloads(scripts) {
    const found = new Set(scripts);
    for (const name of found) {
        const source = readFileSync(join(site, PORTAL_DIR, name), 'utf8');
        for (const [, spec] of source.matchAll(/^\s*import\s+(?:[^'"]*?from\s+)?['"]\.\/([^'"]+)['"]/gm)) found.add(spec);
    }
    return [...found].filter((name) => !scripts.includes(name))
        .map((name) => `    <link rel="modulepreload" href="${PORTAL_DIR}/${name}">`).join('\n');
}

// ゲームを変えるときの選択肢（各ゲームのロビーの画面が読む）。オンライン対戦のあるゲームだけ
writeFileSync(join(site, 'games.json'), JSON.stringify(entries.filter(entry => entry.online)
    .map(({ game, name }) => ({ game, name, online: true }))) + '\n');

// 入口のページのアイコン（「遊」の字。#68）とホーム画面の名前。アイコンは scripts/portal/icons/ に作ってある
// 字の形は M PLUS Rounded 1c ExtraBold（SIL Open Font License）から path にしたもの
// 作り直すとき: scripts/portal/icon-art.svg を packages/puzzle-kit/tools/icons.mjs の makeIcons に渡す（背景 #f2693a、publicDir は scripts/portal/icons）
cpSync(join(root, 'scripts', 'portal', 'icons'), site, { recursive: true });
writeFileSync(join(site, 'manifest.webmanifest'), JSON.stringify({
    name: 'あそびば',
    short_name: 'あそびば',
    description: 'ブラウザで遊べるボードゲーム・カードゲーム・パズルの遊び場',
    lang: 'ja',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: '#f4f1ea',
    theme_color: '#f2693a',
    icons: [
        { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }
    ]
}, null, 4) + '\n');

writeFileSync(join(site, 'index.html'), `<!DOCTYPE html>
<html lang="ja">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>あそびば</title>
    <link rel="icon" href="favicon.svg" type="image/svg+xml">
    <link rel="icon" href="favicon.png" type="image/png" sizes="64x64">
    <link rel="apple-touch-icon" href="apple-touch-icon.png">
    <link rel="manifest" href="manifest.webmanifest">
${modulePreloads(['page.js', 'stats.js', 'settings.js', 'rooms.js'])}
    <meta name="apple-mobile-web-app-title" content="あそびば">
    <style>
        :root { color-scheme: light dark; --bg: #f4f1ea; --fg: #1f1d1a; --card: #fff; --muted: #6b665d; --line: #d9d3c7; --accent: #2f6fd0; --on-accent: #fff; --star: #e0a100; --brand-from: #d6420f; --brand-to: #c27200; --brand-shadow: rgb(255 255 255 / 0.7); }
        @media (prefers-color-scheme: dark) { :root { --bg: #16151a; --fg: #ece8e1; --card: #23222a; --muted: #a09a90; --line: #3a3842; --accent: #7aa7ff; --on-accent: #10131a; --star: #ffc940; --brand-from: #ff8a5c; --brand-to: #ffc94d; --brand-shadow: rgb(0 0 0 / 0.4); } }
        * { box-sizing: border-box; }
        body { margin: 0; background: var(--bg); color: var(--fg); font-family: system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif; }
        header { padding: 32px 16px 8px; max-width: 1080px; margin: 0 auto; }
        h1 { margin: 0; font-size: 1.6rem; letter-spacing: 0.02em; }
        /* 見出し：アイコン＋暖色のグラデーションの丸ゴシック。文字は「あそびば」のまま（飾りは aria-hidden の SVG） */
        .brand { display: flex; align-items: center; gap: 10px; }
        .brand img { flex: none; width: 40px; height: 40px; border-radius: 9px; box-shadow: 0 1px 3px rgb(0 0 0 / 0.2); }
        .brand-text { font-family: "Hiragino Maru Gothic ProN", "Yu Gothic", "Hiragino Sans", "Noto Sans JP", system-ui, sans-serif; font-size: 1.9rem; font-weight: 800; line-height: 1.1; letter-spacing: 0.1em; background: linear-gradient(100deg, var(--brand-from), var(--brand-to)); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; color: var(--brand-from); filter: drop-shadow(0 1px 0 var(--brand-shadow)); padding-right: 0.1em; }
        .brand-spark { flex: none; width: 14px; height: 14px; margin-left: -4px; align-self: flex-start; margin-top: 2px; fill: var(--brand-to); }
        header p { margin: 6px 0 0; color: var(--muted); font-size: 0.9rem; }
        #filters { max-width: 1080px; margin: 0 auto; padding: 8px 16px 0; display: grid; gap: 10px; }
        #filters[hidden] { display: none; }
        form { margin: 0; }
        input[type="search"] { width: 100%; font: inherit; font-size: 1rem; padding: 10px 14px; border-radius: 12px; border: 1px solid var(--line); background: var(--card); color: inherit; }
        input[type="search"]:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
        #filter-groups { display: grid; gap: 10px; }
        #filter-groups[hidden] { display: none; }
        .group { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; }
        .label { flex: 0 0 auto; min-width: 7.5em; font-size: 0.8rem; font-weight: 600; color: var(--muted); }
        .label small { font-weight: 400; }
        .chips { display: flex; flex-wrap: wrap; gap: 6px; flex: 1 1 260px; min-width: 0; }
        #filters button { font: inherit; font-size: 0.85rem; padding: 6px 12px; min-height: 34px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: inherit; cursor: pointer; }
        #filters button[data-excluded="true"] { text-decoration: line-through; text-decoration-thickness: 2px; border-style: dashed; color: var(--muted); }
        #filters button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
        #filters button:focus-visible, #empty button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        /* 範囲のシークバー（2つの摘み）。摘みは指で触りやすい 28px、行の高さは 44px。2つの input を重ね、摘みだけが触れるようにする */
        .range { flex: 1 1 260px; min-width: 0; max-width: 520px; }
        .range-track { position: relative; height: 44px; }
        .range-track::before { content: ""; position: absolute; left: 14px; right: 14px; top: 50%; height: 4px; margin-top: -2px; border-radius: 2px; background: var(--line); }
        .range-fill { position: absolute; top: 50%; height: 4px; margin-top: -2px; border-radius: 2px; background: var(--accent); pointer-events: none; }
        .range-track input[type="range"] { position: absolute; left: 0; top: 0; width: 100%; height: 44px; margin: 0; padding: 0; background: transparent; pointer-events: none; -webkit-appearance: none; appearance: none; touch-action: pan-y; }
        .range-track input[type="range"]::-webkit-slider-runnable-track { height: 44px; background: transparent; border: none; }
        .range-track input[type="range"]::-moz-range-track { height: 44px; background: transparent; border: none; }
        .range-track input[type="range"]::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; pointer-events: auto; width: 28px; height: 28px; margin-top: 8px; border-radius: 50%; border: 3px solid var(--card); background: var(--accent); box-shadow: 0 0 0 1px var(--accent), 0 1px 3px rgb(0 0 0 / 0.3); cursor: grab; }
        .range-track input[type="range"]::-moz-range-thumb { pointer-events: auto; box-sizing: border-box; width: 28px; height: 28px; border-radius: 50%; border: 3px solid var(--card); background: var(--accent); box-shadow: 0 0 0 1px var(--accent), 0 1px 3px rgb(0 0 0 / 0.3); cursor: grab; }
        .range-track input[type="range"]:focus-visible::-webkit-slider-thumb { outline: 2px solid var(--fg); outline-offset: 2px; }
        .range-track input[type="range"]:focus-visible::-moz-range-thumb { outline: 2px solid var(--fg); outline-offset: 2px; }
        .range-ends { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: 0.75rem; color: var(--muted); }
        .range-readout { flex: 1; text-align: center; font-size: 0.85rem; font-weight: 600; color: var(--fg); }
        .status { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; }
        .actions button { white-space: nowrap; }
        .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
        #filters .with-icon { display: inline-flex; align-items: center; gap: 5px; }
        #filters .with-icon svg { width: 16px; height: 16px; flex: none; fill: currentColor; }
        #filters .toggle { font-weight: 600; }
        #filters .toggle::after { content: "▾"; margin-left: 4px; }
        #filters .toggle[aria-expanded="true"]::after { content: "▴"; }
        #filters .toggle.active { border-color: var(--accent); color: var(--accent); }
        #count { margin: 0; font-size: 0.9rem; color: var(--muted); }
        #filters .reset, #empty button { border-radius: 8px; font: inherit; font-size: 0.85rem; padding: 6px 12px; min-height: 34px; border: 1px solid var(--line); background: transparent; color: var(--accent); cursor: pointer; }
        #empty { max-width: 1080px; margin: 0 auto; padding: 24px 16px; text-align: center; color: var(--muted); }
        #empty p { margin: 0 0 12px; }
        #results-title { max-width: 1080px; margin: 0 auto; padding: 16px 16px 0; font-size: 0.9rem; color: var(--muted); }
        #games { list-style: none; margin: 0 auto; padding: 8px 16px 16px; max-width: 1080px; display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
        #games li[hidden] { display: none; }
        #games li { position: relative; display: flex; flex-direction: column; }
        #games li > a { flex: 1; }
        /* カードの右上の ☆（押すとお気に入り）。カードの角に重ね、押せる広さは 36px 取る */
        .fav { position: absolute; top: 6px; right: 4px; width: 36px; height: 36px; padding: 0; border: none; border-radius: 999px; background: transparent; color: var(--muted); font: inherit; font-size: 1.2rem; line-height: 1; cursor: pointer; }
        .fav[hidden] { display: none; }
        /* 左上の「?」（詳しい表示。info.js が足す）。見える丸は小さく、押せる広さは 40px */
        .info { position: absolute; top: 4px; left: 0; width: 40px; height: 40px; padding: 4px; border: none; background: transparent; color: var(--muted); font: inherit; cursor: pointer; display: flex; align-items: flex-start; justify-content: flex-start; }
        .info span { width: 22px; height: 22px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); font-size: 13px; font-weight: 700; line-height: 20px; text-align: center; }
        .info:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
        /* 札の人数と時間の目安 */
        .meta { display: flex; flex-wrap: wrap; justify-content: center; font-size: 11px; line-height: 1.35; color: var(--muted); max-width: 100%; margin-top: -4px; }
        .meta span { white-space: nowrap; }
        .no-card-meta .meta { display: none; }
        .group[hidden] { display: none; }
        #info-dialog { width: min(420px, calc(100vw - 32px)); max-height: calc(100dvh - 48px); padding: 16px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); color: var(--fg); }
        #info-dialog::backdrop { background: rgb(0 0 0 / 0.4); }
        .info-head { display: flex; align-items: center; gap: 10px; }
        .info-head img { flex: none; width: 48px; height: 48px; border-radius: 11px; }
        .info-head img[hidden] { display: none; }
        .info-head h2 { margin: 0; font-size: 1.1rem; min-width: 0; overflow-wrap: anywhere; }
        #info-desc { margin: 12px 0; font-size: 0.9rem; line-height: 1.6; overflow-wrap: anywhere; }
        #info-list { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0; font-size: 0.85rem; }
        #info-list dt { color: var(--muted); }
        #info-list dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
        #info-dialog .tool { min-height: 44px; min-width: 88px; justify-content: center; font-size: 0.9rem; padding: 8px 14px; }
        .fav[aria-pressed="true"] { color: var(--star); }
        .fav:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
        #games li > a, .shelf-list a { height: 100%; display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 16px 8px 14px; border-radius: 14px; background: var(--card); color: inherit; text-decoration: none; border-top: 4px solid var(--color); box-shadow: 0 1px 3px rgb(0 0 0 / 0.12); transition: transform 0.12s; }
        #games li > a:hover, #games li > a:focus-visible, .shelf-list a:hover, .shelf-list a:focus-visible { transform: translateY(-2px); }
        #games img, .shelf-list img { border-radius: 16px; }
        /* 「最近遊んだゲーム」「よく遊んでいるゲーム」の横並び（page.js がカードのリンクを複製して入れる。対象がなければ欄ごと隠す） */
        .shelf { max-width: 1080px; margin: 0 auto; padding: 16px 16px 0; }
        .shelf[hidden] { display: none; }
        .shelf h2 { margin: 0 0 6px; font-size: 0.9rem; color: var(--muted); }
        .shelf-list { list-style: none; margin: 0; padding: 2px 2px 10px; display: flex; gap: 12px; overflow-x: auto; }
        .shelf-list li { flex: 0 0 140px; position: relative; }
        .shelf-list.expanded { flex-wrap: wrap; overflow-x: visible; }
        .shelf .more { font: inherit; font-size: 0.85rem; min-height: 44px; padding: 6px 14px; border-radius: 8px; border: 1px solid var(--line); background: transparent; color: var(--accent); cursor: pointer; }
        .shelf .more[hidden] { display: none; }
        .shelf .more:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        .name { font-size: 0.85rem; text-align: center; line-height: 1.35; overflow-wrap: anywhere; }
        #games li.picked > a { outline: 3px solid var(--accent); outline-offset: 3px; }
        #pick-panel { display: grid; gap: 8px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
        #pick-panel[hidden] { display: none; }
        #pick-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; max-width: 560px; margin: 0 auto; width: 100%; }
        #pick-list a { display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0; height: 100%; padding: 12px 6px 10px; border-radius: 12px; color: inherit; text-decoration: none; font-size: 0.95rem; font-weight: 600; text-align: center; background: var(--bg); }
        #pick-list a:hover, #pick-list a:focus-visible { outline: 2px solid var(--accent); }
        #pick-list img { flex: none; width: min(88px, 100%); height: auto; aspect-ratio: 1; border-radius: 16px; }
        #pick-list span { min-width: 0; overflow-wrap: anywhere; line-height: 1.3; }
        #filters #pick-one { justify-self: center; font: inherit; font-size: 1rem; padding: 8px 20px; min-height: 44px; border-radius: 8px; border: 1px solid var(--accent); background: var(--accent); color: var(--on-accent); font-weight: 600; cursor: pointer; }
        #pick-note { margin: 0; text-align: center; font-size: 0.9rem; color: var(--muted); }
        #pick-note[hidden] { display: none; }
        #pick-note a { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; color: var(--accent); font-weight: 600; vertical-align: middle; overflow-wrap: anywhere; }
        #pick-note img { flex: none; border-radius: 12px; }
        .mine { font-size: 0.7rem; font-weight: 600; color: var(--accent); white-space: nowrap; }
        .mine[hidden] { display: none; }
        /* 検索で当たった、変わった遊び方の名前（page.js が入れる） */
        .hit { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; font-size: 0.7rem; line-height: 1.3; text-align: center; color: var(--muted); overflow-wrap: anywhere; }
        .hit a { display: flex; align-items: center; justify-content: center; min-height: 44px; padding: 4px 6px; border: 1px solid var(--accent); border-radius: 10px; font-size: 0.75rem; font-weight: 600; line-height: 1.3; text-align: center; color: var(--accent); background: var(--card); text-decoration: none; overflow-wrap: anywhere; }
        .hit[hidden] { display: none; }
        /* 新しく足したゲームのお知らせ（news.js・page.js） */
        #news { max-width: 1080px; margin: 0 auto; padding: 8px 16px 0; display: flex; align-items: center; gap: 4px; }
        #news[hidden] { display: none; }
        #news button { font: inherit; border: 1px solid var(--line); background: var(--card); color: inherit; border-radius: 8px; min-height: 44px; cursor: pointer; }
        #news button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        #news-show { flex: 1 1 auto; min-width: 0; padding: 4px 10px; font-size: 0.8rem; line-height: 1.35; text-align: left; overflow-wrap: anywhere; }
        #news-close { flex: none; width: 44px; padding: 0; }
        /* 右上の道具（要望・不具合、設定、ログイン／記録）。入りきらなければ右寄せのまま次の行に回す */
        .head-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
        .toolbar { margin-left: auto; display: flex; align-items: center; gap: 6px; }
        .account, #account-user { display: flex; align-items: center; gap: 6px; }
        .account[hidden], #login-open[hidden], #account-user[hidden], #account-note[hidden] { display: none; }
        .tool .short { display: none; }
        .tool, #stats-dialog button, #login-dialog button { font: inherit; font-size: 0.8rem; line-height: 1.2; padding: 7px 11px; min-height: 34px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: inherit; cursor: pointer; white-space: nowrap; text-decoration: none; display: inline-flex; align-items: center; }
        .tool.primary, #info-dialog .tool.primary, #login-dialog button.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); font-weight: 600; }
        /* 設定の歯車（絵だけのボタン。スマホの縦でも押しやすい 40px） */
        .tool.icon { width: 40px; min-height: 40px; padding: 0; justify-content: center; }
        .tool.icon svg { width: 22px; height: 22px; fill: currentColor; fill-rule: evenodd; }
        .tool:focus-visible, #info-dialog .tool:focus-visible, #login-dialog button:focus-visible, #settings-dialog button:focus-visible, #settings-dialog input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        #account-name { max-width: 8em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.8rem; color: var(--muted); }
        #account-note { margin: 4px 0 0; font-size: 0.8rem; color: var(--muted); }
        #login-dialog { width: min(360px, calc(100vw - 32px)); padding: 16px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); color: var(--fg); }
        #login-dialog::backdrop { background: rgb(0 0 0 / 0.4); }
        #login-dialog h2 { margin: 0 0 6px; font-size: 1.1rem; }
        #login-dialog p { margin: 0 0 12px; font-size: 0.8rem; color: var(--muted); line-height: 1.5; }
        #login-dialog input { width: 100%; font: inherit; font-size: 1rem; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: inherit; }
        /* 設定のダイアログ：1行ずつ、押しやすい高さ（44px 以上）で並べる。変えたらすぐ効く */
        #settings-dialog { width: min(420px, calc(100vw - 32px)); max-height: calc(100dvh - 48px); padding: 0; border: 1px solid var(--line); border-radius: 14px; background: var(--card); color: var(--fg); }
        #settings-dialog::backdrop { background: rgb(0 0 0 / 0.4); }
        #settings-dialog [hidden] { display: none; }
        .settings-head { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 16px; background: var(--card); border-bottom: 1px solid var(--line); }
        .settings-head h2 { margin: 0; font-size: 1.1rem; }
        #settings-dialog .tool { min-height: 44px; font-size: 0.9rem; padding: 8px 14px; }
        .settings-section { margin: 0; padding: 12px 16px 6px; border: 0; }
        .settings-section h3, .settings-section legend { margin: 0 0 4px; padding: 0; font-size: 0.85rem; font-weight: 600; color: var(--muted); }
        .settings-note { margin: 4px 0 8px; font-size: 0.75rem; color: var(--muted); line-height: 1.5; }
        .settings-account { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 6px 0 8px; }
        #settings-account-state { flex: 1 1 10em; min-width: 0; font-size: 0.95rem; overflow-wrap: anywhere; }
        .settings-row { display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 6px 0; border-bottom: 1px solid var(--line); font-size: 0.95rem; cursor: pointer; }
        .settings-row:last-of-type { border-bottom: 0; }
        .settings-row input { flex: 0 0 auto; width: 22px; height: 22px; margin: 0; accent-color: var(--accent); }
        .dialog-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
        /* 狭い画面では名前を省き、見出しを少し小さくする（360〜390px で1行に収める） */
        @media (max-width: 420px) {
            h1 { font-size: 1.35rem; }
            .brand img { width: 36px; height: 36px; }
            .brand { gap: 8px; } .brand-text { font-size: 1.4rem; letter-spacing: 0.05em; } .brand-spark { display: none; }
            #account-name, .tool .long { display: none; }
            .tool .short { display: inline; }
            .toolbar, .account, #account-user { gap: 4px; }
            .tool { padding: 7px 9px; }
        }
        #stats-dialog { width: min(560px, calc(100vw - 32px)); max-height: calc(100dvh - 48px); padding: 0; border: 1px solid var(--line); border-radius: 14px; background: var(--card); color: var(--fg); }
        #stats-dialog::backdrop { background: rgb(0 0 0 / 0.4); }
        .stats-head { position: sticky; top: 0; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 16px; background: var(--card); border-bottom: 1px solid var(--line); }
        .stats-head h2 { margin: 0; font-size: 1.1rem; }
        #offline-body, #online-body { padding: 8px 16px 16px; }
        .stats-total, .stats-empty { margin: 4px 0 10px; font-size: 0.9rem; color: var(--muted); }
        .stats-table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
        .stats-table th, .stats-table td { padding: 6px 4px; border-bottom: 1px solid var(--line); vertical-align: top; }
        .stats-table thead th { font-size: 0.75rem; color: var(--muted); font-weight: 600; text-align: right; }
        .stats-table thead th:first-child, .stats-table tbody th { text-align: left; }
        .stats-table td { text-align: right; font-variant-numeric: tabular-nums; width: 3em; }
        .stats-table tbody th a { color: inherit; font-weight: 600; }
        .game-icon { width: 20px; height: 20px; border-radius: 5px; vertical-align: -5px; margin-right: 6px; }
        .stats-table small { display: block; font-weight: 400; font-size: 0.7rem; color: var(--muted); }
        /* 「オンライン」「オフライン」「履歴」のタブ（history.js）。見出しの下に1行で並べる */
        .stats-head { flex-wrap: wrap; padding-bottom: 0; }
        .stats-tabs { flex-basis: 100%; display: flex; gap: 4px; }
        #stats-dialog .stats-tabs button { border: none; border-bottom: 3px solid transparent; border-radius: 0; background: transparent; min-height: 40px; padding: 6px 14px; font-weight: 600; color: var(--muted); }
        #stats-dialog .stats-tabs button[aria-selected="true"] { color: var(--fg); border-bottom-color: var(--accent); }
        #offline-body[hidden], #online-body[hidden], #history-body[hidden] { display: none; }
        /* 履歴：オンライン・オフラインの絞り込み */
        .hist-filter { display: flex; gap: 6px; margin: 4px 0 10px; }
        #stats-dialog .hist-filter button { padding: 5px 12px; min-height: 32px; border-radius: 999px; }
        #stats-dialog .hist-filter button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--on-accent); font-weight: 600; }
        #history-body { padding: 8px 16px 16px; }
        /* 履歴：月・日の一覧（押すと掘り下げる）と、1回ずつの一覧 */
        .hist-periods, .hist-plays { list-style: none; margin: 0; padding: 0; }
        #stats-dialog button.hist-period { width: 100%; display: block; text-align: left; white-space: normal; padding: 10px 10px 8px; margin: 0 0 8px; border-radius: 10px; }
        .hist-period-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
        .hist-period-name { font-weight: 600; font-size: 0.95rem; }
        .hist-count { font-variant-numeric: tabular-nums; font-weight: 600; color: var(--accent); }
        .hist-bar { display: block; height: 6px; margin: 6px 0; border-radius: 3px; background: var(--line); overflow: hidden; }
        .hist-bar span { display: block; height: 100%; border-radius: 3px; background: var(--accent); }
        .hist-chips { display: flex; flex-wrap: wrap; gap: 4px; }
        .hist-chip { font-size: 0.72rem; padding: 2px 7px; border-radius: 999px; background: var(--bg); border: 1px solid var(--line); color: var(--fg); }
        .hist-chip b { font-variant-numeric: tabular-nums; }
        .hist-chip.more { color: var(--muted); }
        .hist-note { display: block; margin-top: 4px; font-size: 0.7rem; color: var(--muted); }
        .hist-help { margin: 8px 0 0; font-size: 0.72rem; color: var(--muted); line-height: 1.5; }
        .hist-nav { display: flex; align-items: center; gap: 8px; margin: 4px 0 10px; flex-wrap: wrap; }
        .hist-nav h3 { margin: 0; font-size: 1rem; }
        .hist-play { display: grid; grid-template-columns: 4.2em 1fr auto; align-items: center; gap: 8px; padding: 8px 2px; border-bottom: 1px solid var(--line); font-size: 0.85rem; }
        .hist-time { font-variant-numeric: tabular-nums; color: var(--muted); }
        .hist-time.backfilled { font-size: 0.65rem; line-height: 1.2; border: 1px dashed var(--line); border-radius: 6px; padding: 2px 4px; text-align: center; }
        .hist-play-main { min-width: 0; }
        .hist-play-main a { color: inherit; font-weight: 600; overflow-wrap: anywhere; }
        .hist-play-main small { display: block; font-size: 0.72rem; color: var(--muted); overflow-wrap: anywhere; }
        .hist-outcome { font-weight: 600; font-size: 0.8rem; white-space: nowrap; }
        .hist-outcome.win { color: var(--accent); }
        .hist-outcome.none, .hist-outcome.draw { color: var(--muted); }
        #stats-dialog button.hist-more { margin-top: 10px; width: 100%; justify-content: center; }
        .vs { list-style: none; margin: 4px 0 0; padding: 0; font-weight: 400; font-size: 0.75rem; color: var(--muted); display: grid; gap: 2px; }
        .vs li { display: flex; gap: 6px; align-items: baseline; }
        .vs .cpu { font-size: 0.65rem; padding: 0 5px; border-radius: 999px; border: 1px solid var(--line); }
        .vs-record { margin-left: auto; white-space: nowrap; }
        #rooms { max-width: 1080px; margin: 0 auto; padding: 8px 16px 0; }
        #rooms[hidden] { display: none; }
        #rooms h2 { margin: 0 0 6px; font-size: 0.9rem; color: var(--muted); }
        #rooms h2[hidden], #rooms-list[hidden], #rooms-note[hidden], #rooms-alert button[hidden] { display: none; }
        /* 部屋ができたときの知らせの切り替え（rooms.js） */
        #rooms-alert { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; font-size: 0.8rem; color: var(--muted); }
        #rooms-alert button { font: inherit; min-height: 44px; padding: 6px 10px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); color: var(--fg); cursor: pointer; }
        #rooms-alert button[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--on-accent); font-weight: 600; }
        #rooms-alert button[aria-pressed="true"]::before { content: "✓ "; }
        #rooms-alert button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        #rooms-note { margin: 4px 0 0; font-size: 0.75rem; color: var(--muted); }
        #room-notice { position: fixed; z-index: 5; left: 0; right: 0; bottom: calc(12px + env(safe-area-inset-bottom)); display: flex; justify-content: center; padding: 0 12px; pointer-events: none; }
        #room-notice > div { display: flex; align-items: center; gap: 8px; width: 100%; max-width: 420px; padding: 10px 10px 10px 14px; border-radius: 14px; border: 1px solid var(--accent); background: var(--card); box-shadow: 0 4px 16px rgb(0 0 0 / 0.3); pointer-events: auto; }
        #room-notice p { flex: 1 1 auto; min-width: 0; margin: 0; display: grid; font-size: 0.85rem; overflow-wrap: anywhere; }
        #room-notice span { font-size: 0.75rem; color: var(--muted); }
        #room-notice a, #room-notice button { flex: none; display: inline-flex; align-items: center; justify-content: center; min-height: 44px; min-width: 44px; border-radius: 8px; font: inherit; font-size: 0.9rem; cursor: pointer; }
        #room-notice a { padding: 0 14px; background: var(--accent); color: var(--on-accent); font-weight: 600; text-decoration: none; }
        #room-notice button { border: 1px solid var(--line); background: transparent; color: inherit; }
        #room-notice a:focus-visible, #room-notice button:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
        @media (prefers-reduced-motion: no-preference) {
            #room-notice > div { animation: room-notice-in 0.25s ease-out; }
            @keyframes room-notice-in { from { opacity: 0; transform: translateY(12px); } }
        }
        #rooms-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); }
        #rooms-list a { display: flex; align-items: baseline; gap: 8px; padding: 10px 12px; min-height: 44px; border-radius: 10px; background: var(--card); color: inherit; text-decoration: none; border-left: 4px solid var(--accent); box-shadow: 0 1px 3px rgb(0 0 0 / 0.12); }
        #rooms-list a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        .room-game { font-weight: 600; font-size: 0.9rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .room-host { flex: 1 1 auto; min-width: 0; font-size: 0.8rem; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .room-count { font-size: 0.8rem; font-weight: 600; color: var(--accent); white-space: nowrap; font-variant-numeric: tabular-nums; }
        @media (max-width: 480px) {
            #filters, #filter-groups { gap: 8px; }
            .group { flex-wrap: nowrap; align-items: flex-start; gap: 8px; }
            .label { min-width: 0; flex: 0 0 5.4em; padding-top: 7px; line-height: 1.3; white-space: nowrap; }
            .label small { display: block; font-size: 0.65rem; white-space: normal; }
            .chips { flex: 1 1 auto; gap: 5px; }
            #filters button { font-size: 0.8rem; padding: 5px 10px; min-height: 32px; }
            #filters .actions button { min-height: 44px; }
            /* 候補の幅は約 99px。7文字ほどの名前が途中で折れないよう、文字を小さく・余白を詰め、文節で折る */
            #pick-list { gap: 8px; }
            #pick-list a { padding: 10px 3px 8px; font-size: 0.8rem; word-break: auto-phrase; }
            #games { grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 10px; } #games img { width: 60px; height: 60px; }
            .shelf-list { gap: 10px; } .shelf-list li { flex-basis: 104px; } .shelf-list img { width: 60px; height: 60px; }
        }
        /* スマホ（狭い画面・指で触る画面）では、絞り込みのチップを指で押せる 44px にする。左の見出しは1段目のチップの中央にそろえる */
        @media (max-width: 480px), (pointer: coarse) {
            #filters button, #filters .reset, #empty button, #stats-dialog .hist-filter button { min-height: 44px; }
            .label { align-self: flex-start; min-height: 44px; padding-top: 0; display: flex; flex-direction: column; justify-content: center; }
        }
    </style>
</head>
<body>
    <header>
        <div class="head-row">
            <h1 class="brand"><img src="favicon.svg" alt="" width="40" height="40"><span class="brand-text">あそびば</span><svg class="brand-spark" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 0c1 7 5 11 12 12-7 1-11 5-12 12-1-7-5-11-12-12 7-1 11-5 12-12z"/></svg></h1>
            <div class="toolbar">
                <a class="tool feedback-link" href="feedback/" title="要望・不具合を送る" aria-label="要望・不具合"><span class="long">要望・不具合</span><span class="short">要望</span></a>
                <div id="account" class="account" hidden>
                    <button type="button" id="login-open" class="tool primary">ログイン</button>
                    <span id="account-user" hidden>
                        <span id="account-name"></span>
                        <button type="button" id="stats-open" class="tool primary">記録</button>
                    </span>
                </div>
                <button type="button" id="settings-open" class="tool icon" aria-label="設定" title="設定" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${gearPath}"/></svg></button>
            </div>
        </div>
        <p id="account-note" hidden></p>
    </header>
    <dialog id="login-dialog" aria-labelledby="login-title">
        <form id="login-form" method="dialog">
            <h2 id="login-title">ログイン</h2>
            <p>名前だけでログインします。遊んだ回数と勝ち負けが残り、ほかのスマホでも同じ名前で見られます。オンライン対戦の名前にもなります</p>
            <input type="text" id="login-name" maxlength="12" placeholder="名前（12文字まで）" aria-label="ログインの名前" autocomplete="nickname" enterkeyhint="done">
            <div class="dialog-actions">
                <button type="button" id="login-cancel">やめる</button>
                <button type="submit" class="primary">ログイン</button>
            </div>
        </form>
    </dialog>
    <dialog id="settings-dialog" aria-labelledby="settings-title">
        <div class="settings-head">
            <h2 id="settings-title">設定</h2><button type="button" id="settings-close" class="tool">閉じる</button>
        </div>
        <section class="settings-section" aria-labelledby="settings-account-title">
            <h3 id="settings-account-title">ログイン</h3>
            <div class="settings-account">
                <span id="settings-account-state" aria-live="polite"></span>
                <button type="button" id="settings-login" class="tool primary">ログイン</button>
                <button type="button" id="settings-stats" class="tool primary" hidden>記録</button>
                <button type="button" id="settings-logout" class="tool" hidden>ログアウト</button>
            </div>
        </section>
        <fieldset class="settings-section">
            <legend>一覧の上に出す欄</legend>
            <label class="settings-row"><input type="checkbox" data-shelf="resume">途中のゲーム</label>
            <label class="settings-row"><input type="checkbox" data-shelf="recent">最近遊んだゲーム</label>
            <label class="settings-row"><input type="checkbox" data-shelf="frequent">よく遊んでいるゲーム</label>
            <label class="settings-row"><input type="checkbox" data-shelf="similar">最近のゲームに似たゲーム</label>
        </fieldset>
        <fieldset class="settings-section">
            <legend>一覧の札</legend>
            <label class="settings-row"><input type="checkbox" data-card-info>人数と時間の目安を出す</label>
        </fieldset>
        <fieldset class="settings-section">
            <legend>一覧の絞り込み</legend>
            <label class="settings-row"><input type="checkbox" data-remember-filters>絞り込みと並び替えを覚える</label>
            <p class="settings-note">オンにすると、一覧を開き直したとき、前回の絞り込み・並び替え（検索の文字は除く）のまま表示します。URL に条件があるときは、URL を優先します</p>
        </fieldset>
        <fieldset class="settings-section">
            <legend>部屋の知らせ</legend>
            <label class="settings-row"><input type="checkbox" data-room-alert="roomSound">部屋ができたら音で知らせる</label>
            <label class="settings-row"><input type="checkbox" data-room-alert="roomNotify">部屋ができたら端末にも通知</label>
            <p class="settings-note" id="settings-room-note"></p>
        </fieldset>
        <fieldset class="settings-section">
            <legend>サウンドの初期値</legend>
            <label class="settings-row"><input type="radio" name="sound-default" value="on">オン</label>
            <label class="settings-row"><input type="radio" name="sound-default" value="off">オフ</label>
            <p class="settings-note">まだサウンドのボタンを切り替えていないゲームを開いたときの状態です。ゲームの中で切り替えたあとは、そのゲームの選んだ状態が優先されます</p>
        </fieldset>
        <section class="settings-section" id="backup-section" aria-labelledby="backup-title" data-prefixes="${escapeHtml(backupPrefixes.join(' '))}">
            <h3 id="backup-title">記録の引っ越し</h3>
            <p class="settings-note">この端末の記録（途中の対局・成績・設定など）を1つのファイルにして、別の端末で読み込めます。ログインの名前と、オンライン対戦の参加情報は入りません（別の端末では、同じ名前でログインしてください）。読み込むのは、自分で書き出したファイルだけにしてください</p>
            <div class="settings-account">
                <button type="button" id="backup-save" class="tool">ファイルに保存</button>
                <button type="button" id="backup-share" class="tool" hidden>共有して送る</button>
                <button type="button" id="backup-load" class="tool">ファイルから読み込む</button>
                <input type="file" id="backup-file" accept=".json,application/json" hidden>
            </div>
            <p class="settings-note" id="backup-status" role="status" aria-live="polite" style="overflow-wrap: anywhere"></p>
            <div id="backup-confirm" hidden>
                <fieldset id="backup-conflict" style="margin: 0; padding: 0; border: 0">
                    <legend>ぶつかる記録の扱い</legend>
                    <label class="settings-row"><input type="radio" name="backup-conflict" value="keep" checked>今の端末を残す</label>
                    <label class="settings-row"><input type="radio" name="backup-conflict" value="replace">ファイルで置き換える</label>
                </fieldset>
                <div class="settings-account">
                    <button type="button" id="backup-apply" class="tool primary">読み込む</button>
                    <button type="button" id="backup-cancel" class="tool">やめる</button>
                </div>
            </div>
            <div class="settings-account"><button type="button" id="backup-reload" class="tool primary" hidden>画面を読み直す</button></div>
        </section>
    </dialog>
    <dialog id="info-dialog" aria-labelledby="info-title" aria-describedby="info-desc">
        <div class="info-head"><img id="info-icon" alt="" width="48" height="48" hidden><h2 id="info-title"></h2></div>
        <p id="info-desc" aria-live="polite"></p>
        <dl id="info-list"></dl>
        <div class="dialog-actions">
            <button type="button" id="info-close" class="tool">閉じる</button>
            <a id="info-play" class="tool primary">遊ぶ</a>
        </div>
    </dialog>
    <dialog id="stats-dialog" aria-labelledby="stats-title">
        <div class="stats-head">
            <h2 id="stats-title">記録</h2><button type="button" id="stats-close">閉じる</button>
            <div class="stats-tabs" role="tablist" aria-label="記録の見方">
                <button type="button" role="tab" id="tab-online" data-tab="online" aria-controls="online-body" aria-selected="true">オンライン</button>
                <button type="button" role="tab" id="tab-offline" data-tab="offline" aria-controls="offline-body" aria-selected="false" tabindex="-1">オフライン</button>
                <button type="button" role="tab" id="tab-history" data-tab="history" aria-controls="history-body" aria-selected="false" tabindex="-1">履歴</button>
            </div>
        </div>
        <div id="online-body" role="tabpanel" aria-labelledby="tab-online"></div>
        <div id="offline-body" role="tabpanel" aria-labelledby="tab-offline" hidden></div>
        <div id="history-body" role="tabpanel" aria-labelledby="tab-history" hidden></div>
    </dialog>
    <section id="rooms" aria-labelledby="rooms-title" hidden>
        <h2 id="rooms-title">いま立っている部屋</h2>
        <ul id="rooms-list"></ul>
        <div id="rooms-alert" role="group" aria-label="部屋の知らせ">
            <span aria-hidden="true">部屋ができたら</span>
            <button type="button" data-room-alert="roomSound" aria-pressed="false" aria-label="部屋ができたら音で知らせる">音で知らせる</button>
            <button type="button" data-room-alert="roomNotify" aria-pressed="false" aria-label="部屋ができたら端末にも通知" hidden>端末にも通知</button>
        </div>
        <p id="rooms-note" role="status" hidden></p>
    </section>
    <div id="room-notice" role="status" aria-live="polite"></div>
    <section id="filters" aria-label="検索と絞り込み" hidden>
        <form role="search">
            <input type="search" id="q" placeholder="名前で探す（例：かたん、Azul）" aria-label="ゲームの名前で探す" autocomplete="off" enterkeyhint="search">
        </form>
        <div class="status">
            <div class="actions">
                <button type="button" id="filter-toggle" class="toggle" aria-expanded="false" aria-controls="filter-groups">絞り込み<span id="filter-count"></span></button>
                <button type="button" id="fav-filter" aria-pressed="false" title="お気に入りにしたゲームだけを出す">★ お気に入り</button>
                <button type="button" id="played-filter" data-state="" aria-pressed="false" title="押すたびに、プレイ済だけ → 未プレイだけ → 絞り込みなし、と変わる">プレイ済</button>
                <button type="button" id="easy-filter" class="with-icon" aria-pressed="false" title="「とても短い」と「かんたん」をまとめて選ぶショートカット"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M11 22V12h2v10z"/><path d="M12 13C12 8 8.500 5.500 3 5.500 3 10.500 6 13.500 12 13z"/><path d="M12 11C12 6.500 15 3 21 3 21 8 18 11.500 12 11z"/></svg>初心者向け</button>
                <button type="button" id="random-pick" title="いま表示されているゲーム（絞り込んでいれば、その中）から、おまかせで選ぶ。出ているときにもう一度押すと閉じる" aria-expanded="false" aria-controls="pick-panel" disabled>おまかせ</button>
                <button type="button" id="filter-clear" class="reset" hidden>解除</button>
            </div>
            <p id="count" aria-live="polite"></p>
        </div>
        <section id="pick-panel" aria-label="おまかせの候補" hidden>
            <p id="pick-note" aria-live="polite" hidden>おまかせ：<a id="pick-link"></a></p>
            <button type="button" id="pick-one">おまかせで1本</button>
            <ul id="pick-list"></ul>
        </section>
        <div id="filter-groups" hidden>
${filters}
        </div>
    </section>
    <div id="news" role="region" aria-label="新しいゲームのお知らせ" hidden>
        <button type="button" id="news-show"></button>
        <button type="button" id="news-close" aria-label="お知らせを閉じる" title="閉じる">×</button>
    </div>
    <main>
        <div id="shelves">
        <section id="resume" class="shelf" aria-labelledby="resume-title" hidden>
            <h2 id="resume-title">途中のゲーム</h2>
            <ul id="resume-list" class="shelf-list"></ul>
            <button type="button" id="resume-more" class="more" aria-controls="resume-list" aria-expanded="false" hidden></button>
        </section>
        <section id="recent" class="shelf" aria-labelledby="recent-title" hidden>
            <h2 id="recent-title">最近遊んだゲーム</h2>
            <ul id="recent-list" class="shelf-list"></ul>
        </section>
        <section id="frequent" class="shelf" aria-labelledby="frequent-title" hidden>
            <h2 id="frequent-title">よく遊んでいるゲーム</h2>
            <ul id="frequent-list" class="shelf-list"></ul>
        </section>
        <section id="similar" class="shelf" aria-labelledby="similar-title" hidden>
            <h2 id="similar-title">好きそうなゲーム</h2>
            <ul id="similar-list" class="shelf-list"></ul>
        </section>
        </div>
        <section id="results" aria-labelledby="results-title">
        <h2 id="results-title">すべてのゲーム（${entries.length}本）</h2>
        <ul id="games">
${cards}
        </ul>
        <div id="empty" hidden>
            <p id="empty-text">条件に合うゲームはありません</p>
            <button type="button" data-reset>条件をクリア</button>
        </div>
        </section>
    </main>
    <script src="${PORTAL_DIR}/pwa.js"></script>
    <script type="module" src="${PORTAL_DIR}/page.js"></script>
    <script type="module" src="${PORTAL_DIR}/stats.js"></script>
    <script type="module" src="${PORTAL_DIR}/settings.js"></script>
    <script type="module" src="${PORTAL_DIR}/rooms.js"></script>
</body>
</html>
`);

// GitHub のアカウントなしで要望・不具合を送るページ _site/feedback/（scripts/feedback/。docs/feedback.md）
writeFeedbackPage(site, { games: entries.map(({ game, name }) => ({ game, name })) });

// 各ゲームの写しの index.html に、import でたどる JS の先読みを足す（scripts/lib/module-preload.mjs。元のファイルは変えない）
const preloads = games.map((game) => preloadPage(join(site, game)));
console.log(`先読み（modulepreload）を足しました：1本あたり最大 ${Math.max(0, ...preloads.map((p) => p.count))} 件、合計 ${Math.round(preloads.reduce((sum, p) => sum + p.bytes, 0) / 1024)}KB`);

// 最後に、写しの JS・CSS のコメントと字下げを落とす（scripts/lib/strip-comments.mjs）
const stripped = await stripDirs([...games, PORTAL_DIR].map((name) => join(site, name)));
if (stripped) console.log(`コメントと字下げを落としました：${stripped.stripped} ファイル（元のまま ${stripped.kept}）、${Math.round(stripped.saved / 1024 / 1024)}MB 減`);
else console.warn('esbuild がないので、JS・CSS は元のまま公開します（npm ci すると、コメントと字下げを落とします）');

console.log(`${entries.length} 本を _site/ に集めました`);
const unadded = entries.filter((e) => !added[e.game]).map((e) => e.game);
if (unadded.length > 0) console.warn(`追加日がなく、新着にならないゲーム（node scripts/portal/update-added.mjs で足す）: ${unadded.join(', ')}`);
const unread = entries.filter((e) => !hasReading(e.name, e.aliases)).map((e) => e.game);
if (unread.length > 0) console.warn(`名前に漢字・英字があり、読み（portal.aliases の仮名だけの別名）がないため、一覧の並びの後ろに回るゲーム: ${unread.join(', ')}`);
if (missing.length > 0) console.warn(`検索・絞り込みの情報が足りないゲーム（check-games.mjs で確かめる）: ${missing.join(', ')}`);
