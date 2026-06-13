#!/usr/bin/env node
/**
 * generate-audio-elevenlabs.mjs
 *
 * ElevenLabs API を使ってナレーション音声とSRTを自動生成する。
 * Azure 版（generate-audio.mjs）と同じ入出力インターフェース。
 *
 * 使い方:
 *   node scripts/generate-audio-elevenlabs.mjs --input ./input/script.txt --output ./input
 *
 * 必要な環境変数:
 *   ELEVENLABS_API_KEY  = ElevenLabs API キー
 *   ELEVENLABS_VOICE_ID = 使用するボイスID（省略時はデフォルトボイス）
 *
 * ボイスIDの確認方法:
 *   curl -H "xi-api-key: YOUR_KEY" https://api.elevenlabs.io/v1/voices | jq '.voices[] | {name, voice_id}'
 *
 * デフォルトボイス（日本語対応多言語ボイス）:
 *   Xb7hH8MSUJpSbSDYk0k2 ... Matilda（自然な女性ボイス）
 *   XrExE9yKIg1WjnnlVkGX ... Lily（落ち着いた女性ボイス）
 *   TX3LPaxmHKxFdv7VOQHJ ... Liam（男性ボイス）
 *
 * 入力:
 *   script.txt - ナレーション台本（1行1テロップ、空行でスライド区切り）
 *
 * 出力:
 *   narration.mp3 - 結合されたナレーション音声
 *   narration.srt - 字幕ファイル（タイムスタンプ付き）
 */

import fs from "fs";
import path from "path";
import https from "https";
import { parseBuffer } from "music-metadata";

// ========================================
// 設定
// ========================================

const ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY;

// デフォルトボイス（Adam - 無料プランで使えるプリメイドボイス、多言語対応）
// 無料プランで使えるその他の男性ボイス:
//   Antoni: ErXwobaYiN019PkySvjV
//   Josh:   TxGEqnHWrfWFTfGW9XjX
//   Arnold: VR6AewLTigWG4xSOukaG
//   Sam:    yoZ06aMxZJJ28mfd3POQ
// ※ 有料プランにアップグレードすれば Voice Library の日本語特化ボイスも使用可能
const DEFAULT_VOICE_ID = "pNInz6obpgDQGcFmaJgB"; // Adam

// 引数パース
const args = process.argv.slice(2);
const inputFile = args.includes("--input")
  ? args[args.indexOf("--input") + 1]
  : "./input/script.txt";
const outputDir = args.includes("--output")
  ? args[args.indexOf("--output") + 1]
  : "./input";
const voiceId = process.env.ELEVENLABS_VOICE_ID ||
  (args.includes("--voice") ? args[args.indexOf("--voice") + 1] : DEFAULT_VOICE_ID);

// ElevenLabs モデル（eleven_multilingual_v2 が日本語に最適）
const MODEL_ID = "eleven_multilingual_v2";

// 音声設定
const VOICE_SETTINGS = {
  stability: 0.5,         // 安定性（0.0-1.0）
  similarity_boost: 0.75, // 類似度（0.0-1.0）
  style: 0.0,             // スタイル誇張（0.0-1.0）
  use_speaker_boost: true,
};

// ========================================
// ElevenLabs REST API
// ========================================

/**
 * ElevenLabs TTS API で音声合成
 * @param {string} text - 読み上げテキスト（プレーンテキスト、SSML不可）
 * @param {string} vid - Voice ID
 * @returns {Promise<Buffer>} MP3 音声バッファ
 */
async function synthesizeSpeech(text, vid) {
  const body = JSON.stringify({
    text,
    model_id: MODEL_ID,
    voice_settings: VOICE_SETTINGS,
    output_format: "mp3_44100_128",
  });

  return new Promise((resolve, reject) => {
    const options = {
      hostname: "api.elevenlabs.io",
      path: `/v1/text-to-speech/${vid}`,
      method: "POST",
      headers: {
        "xi-api-key": ELEVENLABS_API_KEY,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body),
      },
    };

    const req = https.request(options, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        if (res.statusCode === 200) {
          resolve(Buffer.concat(chunks));
        } else {
          const errBody = Buffer.concat(chunks).toString();
          reject(new Error(`ElevenLabs API エラー: ${res.statusCode} ${errBody}`));
        }
      });
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

// ========================================
// テキスト前処理
// ========================================

/**
 * ElevenLabs 向けテキスト前処理
 * - {漢字|よみがな} 記法 → よみがな に変換
 *   例: {生成AI|せいせいエーアイ} → せいせいエーアイ
 * - script.txt で読み間違いやすい単語を {元の語|よみがな} で記載するとここで変換される
 */
function preprocessTextForElevenLabs(text) {
  return text.replace(/\{([^|]+)\|([^}]+)\}/g, '$2');
}

// ========================================
// 台本パーサー（generate-audio.mjs と同じ）
// ========================================

function parseScript(content) {
  const lines = content.split("\n");
  const entries = [];
  let slideIndex = 1;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();

    if (line === "") {
      slideIndex++;
      i++;
      continue;
    }

    if (line.startsWith("#")) {
      i++;
      continue;
    }

    const nextLine = i + 1 < lines.length ? lines[i + 1].trim() : "";
    const isQuoteLine = /^[「『]/.test(line);
    const nextIsRelated =
      nextLine !== "" &&
      !nextLine.startsWith("#") &&
      (/^[「『]/.test(nextLine) ||
        (isQuoteLine && !nextLine.startsWith("#") && nextLine !== ""));

    if (isQuoteLine && nextIsRelated) {
      entries.push({
        text: `${line}\n${nextLine}`,
        lines: 2,
        slideIndex,
        speakText: preprocessTextForElevenLabs(`${line} ${nextLine}`),
      });
      i += 2;
    } else {
      entries.push({
        text: line,
        lines: 1,
        slideIndex,
        speakText: preprocessTextForElevenLabs(line),
      });
      i++;
    }
  }

  return entries;
}

// ========================================
// SRT生成
// ========================================

function formatTimecode(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.round((seconds % 1) * 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

function generateSRT(entries) {
  return entries
    .map((entry, i) => {
      return `${i + 1}\n${formatTimecode(entry.startTime)} --> ${formatTimecode(entry.endTime)}\n${entry.text}`;
    })
    .join("\n\n");
}

// ========================================
// メイン処理
// ========================================

async function main() {
  console.log("🎙️  ElevenLabs TTS 音声生成ツール");
  console.log(`   モデル: ${MODEL_ID}`);
  console.log(`   ボイスID: ${voiceId}`);
  console.log("");

  // 環境変数チェック
  if (!ELEVENLABS_API_KEY) {
    console.error("❌ 環境変数 ELEVENLABS_API_KEY が設定されていません");
    console.error("");
    console.error("設定方法:");
    console.error("  export ELEVENLABS_API_KEY=your_key_here");
    console.error("  export ELEVENLABS_VOICE_ID=voice_id_here  # 省略可");
    console.error("");
    console.error("ElevenLabsのAPI Key: https://elevenlabs.io/app/settings/api-keys");
    console.error("利用可能なボイス一覧:");
    console.error("  curl -H 'xi-api-key: YOUR_KEY' https://api.elevenlabs.io/v1/voices | jq '.voices[] | {name, voice_id}'");
    process.exit(1);
  }

  // 1. 台本読み込み
  if (!fs.existsSync(inputFile)) {
    console.error(`❌ 台本ファイルが見つかりません: ${inputFile}`);
    process.exit(1);
  }
  const scriptContent = fs.readFileSync(inputFile, "utf-8");
  const entries = parseScript(scriptContent);
  console.log(`✅ 台本読み込み完了: ${entries.length}エントリ`);

  // 2. 各エントリの音声を合成
  const audioBuffers = [];
  let currentTime = 0;
  const GAP_SECONDS = 0; // MP3は無音なし連結のためギャップ0

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    console.log(
      `🔊 [${i + 1}/${entries.length}] 合成中: ${entry.speakText.substring(0, 30)}...`
    );

    try {
      const audioBuffer = await synthesizeSpeech(entry.speakText, voiceId);

      // music-metadata で実際の MP3 再生時間を取得
      const meta = await parseBuffer(audioBuffer, { mimeType: "audio/mpeg" });
      const estimatedDuration = meta.format.duration ?? audioBuffer.length / (128 * 1000 / 8);

      entry.startTime = currentTime;
      entry.endTime = currentTime + estimatedDuration;
      entry.audioBuffer = audioBuffer;

      audioBuffers.push(audioBuffer);
      currentTime = entry.endTime + GAP_SECONDS;

      // API レートリミット対策（ElevenLabs は並列制限あり）
      await new Promise((r) => setTimeout(r, 200));
    } catch (err) {
      console.error(`❌ エントリ${i + 1}の合成に失敗: ${err.message}`);
      // フォールバックせず即中断（空ファイルを作るのを防ぐ）
      throw err;
    }
  }

  // 3. MP3結合・保存
  if (audioBuffers.length === 0) {
    throw new Error(
      "音声が1件も生成されませんでした。\n" +
      "以下を確認してください：\n" +
      "  1. ELEVENLABS_API_KEY が正しく設定されているか\n" +
      "     確認: echo $ELEVENLABS_API_KEY\n" +
      "  2. ELEVENLABS_VOICE_ID が正しいか（省略時はデフォルトボイス）\n" +
      "     確認: echo $ELEVENLABS_VOICE_ID\n" +
      "  3. ElevenLabs のクレジット残量があるか\n" +
      "     確認: curl -s -H \"xi-api-key: $ELEVENLABS_API_KEY\" https://api.elevenlabs.io/v1/user | jq '.subscription.character_count,.subscription.character_limit'"
    );
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const combinedAudio = Buffer.concat(audioBuffers);
  const mp3Path = path.join(outputDir, "narration.mp3");
  fs.writeFileSync(mp3Path, combinedAudio);
  console.log(`✅ 音声ファイル保存: ${mp3Path} (${(combinedAudio.length / 1024 / 1024).toFixed(1)}MB)`);

  // 4. SRT生成・保存
  const srtContent = generateSRT(entries);
  const srtPath = path.join(outputDir, "narration.srt");
  fs.writeFileSync(srtPath, srtContent, "utf-8");
  console.log(`✅ SRTファイル保存: ${srtPath}`);

  // 5. スライドマッピング自動生成
  const slideGroups = {};
  entries.forEach((entry, i) => {
    if (!slideGroups[entry.slideIndex]) {
      slideGroups[entry.slideIndex] = { start: i + 1, end: i + 1 };
    } else {
      slideGroups[entry.slideIndex].end = i + 1;
    }
  });

  const slidesDir = path.join(outputDir, "slides");
  if (fs.existsSync(slidesDir)) {
    const slideFiles = fs
      .readdirSync(slidesDir)
      .filter((f) => /\.(jpg|jpeg|png)$/i.test(f))
      .sort();

    const slideKeys = Object.keys(slideGroups).sort(
      (a, b) => Number(a) - Number(b)
    );
    const mapping = slideKeys.map((key, i) => ({
      slideFile: slideFiles[i] || `${String(i + 1).padStart(2, "0")}.jpg`,
      startSubIndex: slideGroups[key].start,
      endSubIndex: slideGroups[key].end,
      note: `スライド${i + 1}（台本セクション${key}）`,
    }));

    const mappingPath = path.join(outputDir, "mapping.json");
    fs.writeFileSync(mappingPath, JSON.stringify(mapping, null, 2), "utf-8");
    console.log(`✅ マッピングファイル保存: ${mappingPath}`);
  }

  // 完了サマリー
  const totalDuration = entries[entries.length - 1].endTime;
  console.log(`\n🎬 音声生成完了!`);
  console.log(`   テロップ数: ${entries.length}`);
  console.log(`   総尺: ${totalDuration.toFixed(1)}秒`);
  console.log(`   ボイスID: ${voiceId}`);
  console.log(`\n次のステップ:`);
  console.log(`   node scripts/generate-composition.mjs   → Remotionデータ生成`);
  console.log(`   npx remotion render TrainingVideo out/video.mp4   → MP4書き出し`);
}

main().catch((err) => {
  console.error("❌ エラー:", err.message);
  process.exit(1);
});
