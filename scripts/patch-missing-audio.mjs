#!/usr/bin/env node
/**
 * patch-missing-audio.mjs
 *
 * Entry 113 と 114 の音声が欠落している問題を修正するパッチスクリプト。
 *
 * 実行:
 *   node scripts/patch-missing-audio.mjs
 *
 * 処理内容:
 *   1. Entry 113/114 の音声を Azure TTS で新規合成
 *   2. ffmpeg で音声スプライス（654.024秒の位置に挿入）
 *   3. SRT のタイムスタンプを修正
 *   4. public/audio/narration.mp3 を更新
 */

import fs from "fs";
import path from "path";
import https from "https";
import { execSync } from "child_process";
import { parseBuffer } from "music-metadata";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");

// .env 読み込み
const envPath = path.join(projectRoot, ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#")) {
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx > 0) {
        const key = trimmed.slice(0, eqIdx).trim();
        const value = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
        if (!process.env[key]) process.env[key] = value;
      }
    }
  }
}

const AZURE_KEY = process.env.AZURE_SPEECH_KEY;
const AZURE_REGION = process.env.AZURE_SPEECH_REGION || "japaneast";

// generate-audio.mjs と同じ設定
const VOICE = "ja-JP-KeitaNeural";
const RATE = "0.95";
const PITCH = "+6%";
const STYLE = "chat";
const STYLE_DEGREE = "1.2";

// 挿入位置（entry 112終了 = entry 113開始）
const INSERT_AT_SECONDS = 654.024;

// Entry 113と114のspeakText（script.txtから）
// 113: line183 + line184(+prefix)
const ENTRY_113_SPEAK = `最後に、思いつきで書いた「ダメなプロンプト」と[pause:100ms]テンプレートを活用した「{型|カタ}のあるプロンプト」で、`;
const ENTRY_113_DISPLAY = `最後に、思いつきで書いた「ダメなプロンプト」と\nテンプレートを活用した「型のあるプロンプト」で、`;
// 114: line185
const ENTRY_114_SPEAK = `アウトプットにどれほど劇的な差が出るのかを比較してみましょう。`;
const ENTRY_114_DISPLAY = ENTRY_114_SPEAK;

// ========================================
// Azure Speech API
// ========================================

async function getAccessToken() {
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: `${AZURE_REGION}.api.cognitive.microsoft.com`,
      path: "/sts/v1.0/issueToken",
      method: "POST",
      headers: { "Ocp-Apim-Subscription-Key": AZURE_KEY, "Content-Length": 0 },
    }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => res.statusCode === 200 ? resolve(data) : reject(new Error(`Token取得失敗: ${res.statusCode}`)));
    });
    req.on("error", reject);
    req.end();
  });
}

function buildSSML(text) {
  let t = text
    .replace(/\{([^|]+)\|([^}]*)\}/g, (_, orig, reading) => reading === "" ? "" : `<sub alias="${reading}">${orig}</sub>`)
    .replace(/\[pause:(\d+)ms\]/g, '<break time="$1ms"/>')
    .replace(/、/g, '、<break time="300ms"/>')
    .replace(/→/g, '→<break time="200ms"/>')
    .replace(/：/g, '：<break time="200ms"/>')
    .replace(/？/g, '？<break strength="none"/><break time="100ms"/>')
    .replace(/」と/g, '」<break time="150ms"/>と')
    .replace(/」「/g, '」<break time="100ms"/>「');

  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis"
    xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="ja-JP">
  <voice name="${VOICE}">
    <mstts:express-as style="${STYLE}" styledegree="${STYLE_DEGREE}">
      <prosody rate="${RATE}" pitch="${PITCH}" volume="+15%">
        ${t}
      </prosody>
    </mstts:express-as>
  </voice>
</speak>`;
}

async function synthesize(speakText, token) {
  const ssml = buildSSML(speakText);
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: `${AZURE_REGION}.tts.speech.microsoft.com`,
      path: "/cognitiveservices/v1",
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-24khz-160kbitrate-mono-mp3",
        "User-Agent": "remotion-training-video",
      },
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => res.statusCode === 200
        ? resolve(Buffer.concat(chunks))
        : reject(new Error(`合成失敗: ${res.statusCode} ${Buffer.concat(chunks).toString()}`))
      );
    });
    req.on("error", reject);
    req.write(ssml);
    req.end();
  });
}

// ========================================
// SRT パーサー / ライター
// ========================================

function parseSRT(content) {
  const entries = [];
  const blocks = content.trim().split(/\n\n+/);
  for (const block of blocks) {
    const lines = block.split("\n");
    if (lines.length < 2) continue;
    const idx = parseInt(lines[0].trim());
    const timeLine = lines[1].trim();
    const m = timeLine.match(/(\d{2}):(\d{2}):(\d{2}),(\d{3}) --> (\d{2}):(\d{2}):(\d{2}),(\d{3})/);
    if (!m) continue;
    const startSec = (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000;
    const endSec = (+m[5]) * 3600 + (+m[6]) * 60 + (+m[7]) + (+m[8]) / 1000;
    const text = lines.slice(2).join("\n");
    entries.push({ idx, startSec, endSec, text });
  }
  return entries;
}

function formatTimecode(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.round((sec % 1) * 1000);
  return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")},${String(ms).padStart(3,"0")}`;
}

function writeSRT(entries) {
  return entries.map(e =>
    `${e.idx}\n${formatTimecode(e.startSec)} --> ${formatTimecode(e.endSec)}\n${e.text}`
  ).join("\n\n");
}

// ========================================
// メイン
// ========================================

async function main() {
  if (!AZURE_KEY) {
    console.error("❌ AZURE_SPEECH_KEY が設定されていません");
    process.exit(1);
  }

  const inputMp3 = path.join(projectRoot, "input", "narration.mp3");
  const publicMp3 = path.join(projectRoot, "public", "audio", "narration.mp3");
  const srtPath = path.join(projectRoot, "input", "narration.srt");
  const tmpDir = "/tmp/audio-patch";
  fs.mkdirSync(tmpDir, { recursive: true });

  console.log("🔑 Azure認証トークン取得中...");
  const token = await getAccessToken();
  console.log("✅ トークン取得完了");

  // Entry 113 合成
  console.log("\n🔊 Entry 113 合成中...");
  console.log(`   テキスト: ${ENTRY_113_SPEAK.substring(0, 50)}...`);
  const buf113 = await synthesize(ENTRY_113_SPEAK, token);
  const meta113 = await parseBuffer(buf113, { mimeType: "audio/mpeg" });
  const dur113 = meta113.format.duration;
  console.log(`   ✅ 合成完了: ${dur113.toFixed(3)}秒`);
  fs.writeFileSync(path.join(tmpDir, "entry113.mp3"), buf113);

  // 2秒待機
  await new Promise(r => setTimeout(r, 2000));

  // Entry 114 合成
  console.log("\n🔊 Entry 114 合成中...");
  console.log(`   テキスト: ${ENTRY_114_SPEAK}`);
  const buf114 = await synthesize(ENTRY_114_SPEAK, token);
  const meta114 = await parseBuffer(buf114, { mimeType: "audio/mpeg" });
  const dur114 = meta114.format.duration;
  console.log(`   ✅ 合成完了: ${dur114.toFixed(3)}秒`);
  fs.writeFileSync(path.join(tmpDir, "entry114.mp3"), buf114);

  // ========================================
  // ffmpeg で音声スプライス
  // ========================================
  console.log("\n✂️  音声ファイルをスプライス中...");

  const part1Path = path.join(tmpDir, "part1.mp3");
  const part2Path = path.join(tmpDir, "part2.mp3");
  const concatListPath = path.join(tmpDir, "concat_list.txt");
  const patchedMp3 = path.join(tmpDir, "narration_patched.mp3");

  // 前半 (0 〜 654.024s)
  execSync(`ffmpeg -y -i "${inputMp3}" -ss 0 -to ${INSERT_AT_SECONDS} -acodec copy "${part1Path}" 2>/dev/null`);
  console.log(`   前半切り出し完了 (0 〜 ${INSERT_AT_SECONDS}s)`);

  // 後半 (654.024s 〜 終端)
  execSync(`ffmpeg -y -i "${inputMp3}" -ss ${INSERT_AT_SECONDS} -acodec copy "${part2Path}" 2>/dev/null`);
  console.log(`   後半切り出し完了 (${INSERT_AT_SECONDS}s 〜)`);

  // concat リスト作成
  fs.writeFileSync(concatListPath, [
    `file '${part1Path}'`,
    `file '${path.join(tmpDir, "entry113.mp3")}'`,
    `file '${path.join(tmpDir, "entry114.mp3")}'`,
    `file '${part2Path}'`,
  ].join("\n"));

  // 結合
  execSync(`ffmpeg -y -f concat -safe 0 -i "${concatListPath}" -acodec libmp3lame -b:a 160k "${patchedMp3}" 2>/dev/null`);

  // 結果確認
  const { execSync: ex } = await import("child_process");
  const newDurStr = execSync(
    `ffprobe -v quiet -show_entries format=duration -of csv=p=0 "${patchedMp3}"`
  ).toString().trim();
  const newDur = parseFloat(newDurStr);
  console.log(`   ✅ スプライス完了: ${newDur.toFixed(3)}秒 (旧: 1137.984秒)`);

  // ========================================
  // SRT 修正
  // ========================================
  console.log("\n📝 SRT タイムスタンプ修正中...");

  const srtContent = fs.readFileSync(srtPath, "utf-8");
  const entries = parseSRT(srtContent);

  // Entry 113 の実際の開始時刻はそのまま (654.024s)
  const start113 = INSERT_AT_SECONDS;
  const end113 = start113 + dur113;
  const start114 = end113;
  const end114 = start114 + dur114;

  // 旧推定値
  const OLD_113_END = 663.774;
  const OLD_114_END = 668.574;
  const shift = (end114) - OLD_114_END;

  console.log(`   Entry 113: ${start113.toFixed(3)}s → ${end113.toFixed(3)}s (実際: ${dur113.toFixed(3)}秒)`);
  console.log(`   Entry 114: ${start114.toFixed(3)}s → ${end114.toFixed(3)}s (実際: ${dur114.toFixed(3)}秒)`);
  console.log(`   Entry 115以降のシフト量: ${shift >= 0 ? "+" : ""}${shift.toFixed(3)}秒`);

  // エントリー修正
  for (const entry of entries) {
    if (entry.idx === 113) {
      entry.startSec = start113;
      entry.endSec = end113;
      entry.text = ENTRY_113_DISPLAY;
    } else if (entry.idx === 114) {
      entry.startSec = start114;
      entry.endSec = end114;
      entry.text = ENTRY_114_DISPLAY;
    } else if (entry.idx >= 115) {
      entry.startSec += shift;
      entry.endSec += shift;
    }
  }

  const newSRT = writeSRT(entries);

  // ========================================
  // ファイル保存
  // ========================================
  console.log("\n💾 ファイル保存中...");

  // バックアップ
  fs.copyFileSync(inputMp3, inputMp3 + ".bak");
  fs.copyFileSync(srtPath, srtPath + ".bak");
  console.log("   バックアップ作成: narration.mp3.bak / narration.srt.bak");

  // 保存
  fs.copyFileSync(patchedMp3, inputMp3);
  fs.copyFileSync(patchedMp3, publicMp3);
  fs.writeFileSync(srtPath, newSRT, "utf-8");
  console.log(`   ✅ narration.mp3 更新 (→ ${(fs.statSync(inputMp3).size / 1024 / 1024).toFixed(1)}MB)`);
  console.log(`   ✅ narration.srt 更新`);
  console.log(`   ✅ public/audio/narration.mp3 更新`);

  console.log("\n✅ パッチ完了！");
  console.log("\n次のステップ:");
  console.log("   node scripts/generate-composition.mjs   → Remotionデータ再生成");
  console.log("   npx remotion render TrainingVideo out/video.mp4 --codec h264 --concurrency 1   → 再レンダリング");
}

main().catch(err => {
  console.error("❌ エラー:", err.message);
  process.exit(1);
});
