#!/usr/bin/env node
/**
 * generate-composition.mjs
 *
 * Claude Code から呼ばれる自動生成スクリプト。
 * input/ フォルダの中身を読み取り、Remotion用のデータを生成する。
 *
 * 使い方:
 *   node scripts/generate-composition.mjs --input ./input --output ./src/generated-data.js
 *
 * 入力フォルダ構成:
 *   input/
 *     ├── narration.srt      # Vrewで生成したSRTファイル
 *     ├── narration.mp3      # Vrewで生成した音声ファイル
 *     ├── bgm.mp3            # BGMファイル
 *     ├── slides/            # 画面資料JPEG
 *     │   ├── 01.jpg
 *     │   ├── 02.jpg
 *     │   └── ...
 *     └── mapping.json       # (任意) スライドマッピング設定
 */

import fs from "fs";
import path from "path";

// ---- 引数パース ----
const args = process.argv.slice(2);
const inputDir = args.includes("--input")
  ? args[args.indexOf("--input") + 1]
  : "./input";
const outputFile = args.includes("--output")
  ? args[args.indexOf("--output") + 1]
  : "./src/generated-data.js";

// --max-duration <秒> を指定すると動画を指定秒数に制限（プレビュー用）
const maxDurationSec = args.includes("--max-duration")
  ? parseFloat(args[args.indexOf("--max-duration") + 1])
  : null;

const FPS = 30;

// ---- SRTパーサー ----
function parseTimecode(tc) {
  const [h, m, rest] = tc.split(":");
  const [s, ms] = rest.split(",");
  return (
    parseInt(h) * 3600 +
    parseInt(m) * 60 +
    parseInt(s) +
    parseInt(ms) / 1000
  );
}

function parseSRT(content) {
  const blocks = content.trim().split(/\n\s*\n/);
  return blocks.map((block) => {
    const lines = block.trim().split("\n");
    const index = parseInt(lines[0]);
    const [startTC, endTC] = lines[1].split(" --> ");
    const textLines = lines.slice(2);
    return {
      index,
      startTime: parseTimecode(startTC.trim()),
      endTime: parseTimecode(endTC.trim()),
      text: textLines.join("\n"),
      lines: textLines.length,
      startFrame: Math.round(parseTimecode(startTC.trim()) * FPS),
      endFrame: Math.round(parseTimecode(endTC.trim()) * FPS),
    };
  });
}

// ---- メイン処理 ----
console.log(`📁 入力フォルダ: ${inputDir}`);
console.log(`📄 出力ファイル: ${outputFile}`);

// 1. SRTファイル読み込み
const srtPath = path.join(inputDir, "narration.srt");
if (!fs.existsSync(srtPath)) {
  console.error(`❌ SRTファイルが見つかりません: ${srtPath}`);
  process.exit(1);
}
const srtContent = fs.readFileSync(srtPath, "utf-8");
const subtitleData = parseSRT(srtContent);
console.log(`✅ SRT読み込み完了: ${subtitleData.length}エントリ`);

// 2. スライドファイル一覧
const slidesDir = path.join(inputDir, "slides");
let slideFiles = [];
if (fs.existsSync(slidesDir)) {
  slideFiles = fs
    .readdirSync(slidesDir)
    .filter((f) => /\.(jpg|jpeg|png)$/i.test(f))
    .sort();
  console.log(`✅ スライド検出: ${slideFiles.length}枚`);
} else {
  console.warn("⚠️ slidesフォルダが見つかりません");
}

// 3. マッピング読み込み or 自動生成
const mappingPath = path.join(inputDir, "mapping.json");
let slideTimeline = [];

if (fs.existsSync(mappingPath)) {
  // 手動マッピングあり
  const mappings = JSON.parse(fs.readFileSync(mappingPath, "utf-8"));
  slideTimeline = mappings.map((m) => {
    const startSub = subtitleData.find((s) => s.index === m.startSubIndex);
    const endSub = subtitleData.find((s) => s.index === m.endSubIndex);
    return {
      slideFile: m.slideFile,
      startFrame: startSub.startFrame,
      endFrame: endSub.endFrame,
      durationInFrames: endSub.endFrame - startSub.startFrame,
    };
  });
  console.log("✅ 手動マッピング読み込み完了");
} else if (slideFiles.length > 0) {
  // 自動マッピング（均等分割）
  const subsPerSlide = Math.ceil(subtitleData.length / slideFiles.length);
  slideTimeline = slideFiles.map((file, i) => {
    const startIdx = i * subsPerSlide;
    const endIdx = Math.min(
      (i + 1) * subsPerSlide - 1,
      subtitleData.length - 1
    );
    return {
      slideFile: file,
      startFrame: subtitleData[startIdx].startFrame,
      endFrame: subtitleData[endIdx].endFrame,
      durationInFrames:
        subtitleData[endIdx].endFrame - subtitleData[startIdx].startFrame,
    };
  });
  console.log("✅ スライド自動マッピング生成完了");
}

// 4. 動画の総尺計算
const lastSub = subtitleData[subtitleData.length - 1];
let totalDurationInFrames = lastSub.endFrame + FPS * 2; // 最後に2秒の余白
if (maxDurationSec !== null) {
  totalDurationInFrames = Math.min(totalDurationInFrames, Math.round(maxDurationSec * FPS));
  console.log(`⚠️  プレビューモード: ${maxDurationSec}秒（${Math.round(maxDurationSec * FPS)}フレーム）に制限`);
}
const totalDurationInSeconds = totalDurationInFrames / FPS;

// 5. 音声ファイルをpublicにコピー
const audioOutputDir = path.resolve("./public/audio");
const slidesOutputDir = path.resolve("./public/slides");
fs.mkdirSync(audioOutputDir, { recursive: true });
fs.mkdirSync(slidesOutputDir, { recursive: true });

// ナレーション
const narrationSrc = path.join(inputDir, "narration.mp3");
if (fs.existsSync(narrationSrc)) {
  fs.copyFileSync(narrationSrc, path.join(audioOutputDir, "narration.mp3"));
  console.log("✅ ナレーション音声コピー完了");
}

// BGM
const bgmSrc = path.join(inputDir, "bgm.mp3");
if (fs.existsSync(bgmSrc)) {
  fs.copyFileSync(bgmSrc, path.join(audioOutputDir, "bgm.mp3"));
  console.log("✅ BGMコピー完了");
}

// スライド
slideFiles.forEach((file) => {
  const src = path.join(slidesDir, file);
  fs.copyFileSync(src, path.join(slidesOutputDir, file));
});
if (slideFiles.length > 0) {
  console.log("✅ スライド画像コピー完了");
}

// 6. データファイル出力
const output = `// 自動生成ファイル - generate-composition.mjs により生成
// 生成日時: ${new Date().toISOString()}

export const FPS = ${FPS};
export const TOTAL_DURATION_FRAMES = ${totalDurationInFrames};
export const TOTAL_DURATION_SECONDS = ${totalDurationInSeconds.toFixed(1)};

export const subtitleData = ${JSON.stringify(subtitleData, null, 2)};

export const slideTimeline = ${JSON.stringify(slideTimeline, null, 2)};
`;

fs.mkdirSync(path.dirname(outputFile), { recursive: true });
fs.writeFileSync(outputFile, output);

console.log(`\n🎬 生成完了!`);
console.log(`   テロップ数: ${subtitleData.length}`);
console.log(`   スライド数: ${slideTimeline.length}`);
console.log(`   総尺: ${totalDurationInSeconds.toFixed(1)}秒 (${totalDurationInFrames}フレーム)`);
console.log(`\n次のステップ:`);
console.log(`   npx remotion studio   → プレビュー`);
console.log(`   npx remotion render TrainingVideo out/video.mp4   → MP4書き出し`);
