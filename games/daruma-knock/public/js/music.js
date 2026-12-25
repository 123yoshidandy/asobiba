// 音（BGM は sound/bgm.js、効果音は共通の sound/effects.js）。.sound-toggle のボタンでまとめて ON/OFF し、localStorage に保存する
import Sound from './sound/engine.mjs';
import './sound/effects.js';
import './sound/bgm.js';

export const music = Sound.setupGameMusic({ library: 'daruma-knock', storageKey: 'daruma-knock.sound', bgm: 'matsuri' });
