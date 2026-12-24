// オフラインでも開けるようにする service worker
// 中身は packages/pwa の js/sw-core.js（同期した写し）。ここには、このゲームのキャッシュの名前と、先に読むファイルの一覧だけを書く
// キャッシュの名前は、直すたびに変えない（変えると、前の版が入れた分が消えて、かえってオフラインに弱くなる）
const CACHE = 'puzzle-triathlon-v1';
const PRECACHE = [
    './', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png',
    'icon-512.png', 'icon-maskable-512.png', 'css/style.css', 'css/theme.css', 'js/asobiba-logo.svg',
    'js/cpu-levels.js', 'js/cpu-player.js', 'js/daily.js', 'js/game.js', 'js/help-pictures.js',
    'js/help-tabs/help-tabs.js', 'js/help.js', 'js/main.js', 'js/motion/motion.js', 'js/music.js',
    'js/netplay/netplay-client.js', 'js/netplay/netplay-client.mjs', 'js/netplay/netplay-lobby.js',
    'js/netplay/user-stats.js', 'js/online-config.js', 'js/puzzle-set.js', 'js/puzzles/common/dom.js',
    'js/puzzles/events.js', 'js/puzzles/futoshiki/examples.js', 'js/puzzles/futoshiki/index.js',
    'js/puzzles/futoshiki/logic.js', 'js/puzzles/futoshiki/render.js', 'js/puzzles/futoshiki/stages.js',
    'js/puzzles/lightup/examples.js', 'js/puzzles/lightup/index.js', 'js/puzzles/lightup/logic.js',
    'js/puzzles/lightup/render.js', 'js/puzzles/nonogram/examples.js', 'js/puzzles/nonogram/index.js',
    'js/puzzles/nonogram/logic.js', 'js/puzzles/nonogram/mosaic.js', 'js/puzzles/nonogram/render.js',
    'js/puzzles/numberlink/examples.js', 'js/puzzles/numberlink/index.js', 'js/puzzles/numberlink/logic.js',
    'js/puzzles/numberlink/render.js', 'js/puzzles/nurikabe/examples.js', 'js/puzzles/nurikabe/index.js',
    'js/puzzles/nurikabe/logic.js', 'js/puzzles/nurikabe/pool.js', 'js/puzzles/nurikabe/render.js',
    'js/puzzles/registry.js', 'js/puzzles/shikaku/examples.js', 'js/puzzles/shikaku/index.js',
    'js/puzzles/shikaku/logic.js', 'js/puzzles/shikaku/render.js', 'js/puzzles/sudoku/examples.js',
    'js/puzzles/sudoku/index.js', 'js/puzzles/sudoku/logic.js', 'js/puzzles/sudoku/render.js',
    'js/puzzles/tents/examples.js', 'js/puzzles/tents/index.js', 'js/puzzles/tents/logic.js',
    'js/puzzles/tents/render.js', 'js/puzzles/triathlon/index.js', 'js/pwa.js', 'js/pwa.mjs', 'js/race-definition.js',
    'js/race.js', 'js/random.js', 'js/records.js', 'js/result-hook.js', 'js/safe-storage.js', 'js/session.js',
    'js/sound/bgm.js', 'js/sound/effects.js', 'js/sound/engine.js', 'js/sound/engine.mjs', 'js/stages.js',
    'js/stats.js', 'js/storage.js', 'js/sw-core.js'
];
importScripts('js/sw-core.js');
