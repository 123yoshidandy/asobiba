// オフラインでも開けるようにする service worker
// 中身は packages/pwa の js/sw-core.js（同期した写し）。ここには、このゲームのキャッシュの名前と、先に読むファイルの一覧だけを書く
// キャッシュの名前は、直すたびに変えない（変えると、前の版が入れた分が消えて、かえってオフラインに弱くなる）
const CACHE = 'thirdforce-v1';
const PRECACHE = [
    './', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png',
    'icon-512.png', 'icon-maskable-512.png', 'css/style.css', 'js/arms.js', 'js/art.js', 'js/asobiba-logo.svg',
    'js/battle.js', 'js/board-pos.js', 'js/board.js', 'js/boost.js', 'js/card-screen.js', 'js/card.js',
    'js/challenges.js', 'js/codec.js', 'js/command-marks.js', 'js/command-screen.js', 'js/command.js',
    'js/cpu-suggest.js', 'js/cpu-tactics.js', 'js/duel-screen.js', 'js/duel.js', 'js/edit-state.js', 'js/editor.js',
    'js/flow-screen.js', 'js/flow.js', 'js/help-pictures.js', 'js/help-tabs/help-tabs.js', 'js/help.js',
    'js/hint-screen.js', 'js/hint-worker.js', 'js/hits.js', 'js/league-run.js', 'js/league-screen.js',
    'js/league-worker.js', 'js/league.js', 'js/lesson-screen.js', 'js/lessons.js', 'js/main.js', 'js/match.js',
    'js/min-lines.js', 'js/motion/motion.js', 'js/music.js', 'js/netplay/netplay-client.js',
    'js/netplay/netplay-client.mjs', 'js/netplay/netplay-lobby.js', 'js/netplay/user-stats.js', 'js/notices.js',
    'js/online-config.js', 'js/puzzle-screen.js', 'js/puzzles.js', 'js/pwa.js', 'js/pwa.mjs', 'js/random.js',
    'js/report.js', 'js/rules-text.js', 'js/rules.js', 'js/safe-storage.js', 'js/sound/bgm.js', 'js/sound/effects.js',
    'js/sound/engine.js', 'js/sound/engine.mjs', 'js/stage-screen.js', 'js/stages.js', 'js/storage.js',
    'js/streak-screen.js', 'js/streak-worker.js', 'js/streak.js', 'js/sw-core.js', 'js/work-screen.js', 'js/work.js',
    'js/worker-run.js'
];
importScripts('js/sw-core.js');
