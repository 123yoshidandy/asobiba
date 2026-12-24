// オフラインでも開けるようにする service worker
// 中身は packages/pwa の js/sw-core.js（同期した写し）。ここには、このゲームのキャッシュの名前と、先に読むファイルの一覧だけを書く
// キャッシュの名前は、直すたびに変えない（変えると、前の版が入れた分が消えて、かえってオフラインに弱くなる）
const CACHE = 'sokoban-v1';
const PRECACHE = [
    './', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png',
    'icon-512.png', 'icon-maskable-512.png', 'css/style.css', 'css/theme.css', 'js/asobiba-logo.svg',
    'js/cpu-levels.js', 'js/cpu-player.js', 'js/custom-editor.js', 'js/custom-stage.js', 'js/daily.js',
    'js/fog-setting.js', 'js/game.js', 'js/help-pictures.js', 'js/help-tabs/help-tabs.js', 'js/help.js', 'js/main.js',
    'js/motion/motion.js', 'js/music.js', 'js/netplay/netplay-client.js', 'js/netplay/netplay-client.mjs',
    'js/netplay/netplay-lobby.js', 'js/netplay/user-stats.js', 'js/online-config.js', 'js/puzzle-set.js',
    'js/puzzles/common/dom.js', 'js/puzzles/registry.js', 'js/puzzles/sokoban/examples.js', 'js/puzzles/sokoban/fog.js',
    'js/puzzles/sokoban/index.js', 'js/puzzles/sokoban/logic.js', 'js/puzzles/sokoban/pull-stages.js',
    'js/puzzles/sokoban/render.js', 'js/puzzles/sokoban/stages.js', 'js/pwa.js', 'js/pwa.mjs', 'js/race-definition.js',
    'js/race.js', 'js/random.js', 'js/records.js', 'js/result-hook.js', 'js/safe-storage.js', 'js/session.js',
    'js/sound/bgm.js', 'js/sound/effects.js', 'js/sound/engine.js', 'js/sound/engine.mjs', 'js/stages.js',
    'js/stats.js', 'js/storage.js', 'js/sw-core.js'
];
importScripts('js/sw-core.js');
