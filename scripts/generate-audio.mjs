#!/usr/bin/env node
/**
 * generate-audio.mjs
 *
 * Azure Speech Service を使ってナレーション音声とSRTを自動生成する。
 * Vrewの「春人（はると）」の代替として Azure Neural TTS を使用。
 *
 * 使い方:
 *   node scripts/generate-audio.mjs --input ./input/script.txt --output ./input
 *
 * 必要な環境変数:
 *   AZURE_SPEECH_KEY    = Azure Speech Serviceのサブスクリプションキー
 *   AZURE_SPEECH_REGION = リージョン（例: japaneast, eastus）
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

// .env ファイルを読み込む（存在する場合）
const envPath = new URL("../.env", import.meta.url).pathname;
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, "utf8");
  for (const line of envContent.split("\n")) {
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

// ========================================
// 設定
// ========================================

const AZURE_KEY = process.env.AZURE_SPEECH_KEY;
const AZURE_REGION = process.env.AZURE_SPEECH_REGION || "japaneast";

// Azure日本語男性ボイス一覧（「春人」に近い声を選択可能）
const VOICE_OPTIONS = {
  keita: "ja-JP-KeitaNeural",     // 落ち着いた男性（春人に最も近い）
  naoki: "ja-JP-NaokiNeural",     // やや若い男性
  daichi: "ja-JP-DaichiNeural",   // 成熟した男性
  masaru: "ja-JP-MasaruMultilingualNeural", // 多言語対応男性
};

// デフォルトボイス（春人に近い声質）
const DEFAULT_VOICE = "ja-JP-KeitaNeural";

// 引数パース
const args = process.argv.slice(2);
const inputFile = args.includes("--input")
  ? args[args.indexOf("--input") + 1]
  : "./input/script.txt";
const outputDir = args.includes("--output")
  ? args[args.indexOf("--output") + 1]
  : "./input";
const voiceName = args.includes("--voice")
  ? VOICE_OPTIONS[args[args.indexOf("--voice") + 1]] || args[args.indexOf("--voice") + 1]
  : DEFAULT_VOICE;
const speakingRate = args.includes("--rate")
  ? args[args.indexOf("--rate") + 1]
  : "0.95"; // 少し速め（聞き取りやすく）
const speakingPitch = args.includes("--pitch")
  ? args[args.indexOf("--pitch") + 1]
  : "+6%"; // やや高め（春人に近づける）

// スピーキングスタイル（抑揚・表現）
// KeitaNeural/NaokiNeural 対応スタイル: "chat", "customerservice"
// DaichiNeural は style 非対応 → null にする
const speakingStyle = args.includes("--style")
  ? args[args.indexOf("--style") + 1]
  : "chat"; // "chat"=自然な会話調（抑揚あり）, "customerservice"=丁寧・明るめ, null=スタイルなし
const styleDegree = args.includes("--style-degree")
  ? args[args.indexOf("--style-degree") + 1]
  : "1.2"; // 1.0=通常, 2.0=強め（0.01～2.0）

// ========================================
// Azure Speech REST API
// ========================================

/**
 * Azure認証トークン取得
 */
async function getAccessToken() {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: `${AZURE_REGION}.api.cognitive.microsoft.com`,
      path: "/sts/v1.0/issueToken",
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": AZURE_KEY,
        "Content-Length": 0,
      },
    };

    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        if (res.statusCode === 200) {
          resolve(data);
        } else {
          reject(new Error(`Token取得失敗: ${res.statusCode} ${data}`));
        }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

/**
 * SSMLを構築
 * - 読み上げ速度の調整（rate）
 * - ピッチの調整（pitch）
 * - ブレーク（間）の挿入
 * - 読み仮名指定（<phoneme>）対応
 *
 * pitch指定例:
 *   "+5%"   → 5%高く
 *   "-10%"  → 10%低く
 *   "+2st"  → 半音2つ分高く（st = semitone）
 *   "high"  → プリセット高め
 *   "x-high" → プリセット非常に高め
 */
function buildSSML(text, voice, rate = "1.0", pitch = "+0%", style = null, degree = "1.0") {
  // 読み仮名記法を処理: {漢字|よみがな} → <sub alias>タグ（日本語Neural TTS向け）
  // {文字|} のように alias が空の場合はその文字を読み上げから除去する
  let processedText = text.replace(
    /\{([^|]+)\|([^}]*)\}/g,
    (_, orig, reading) => reading === "" ? "" : `<sub alias="${reading}">${orig}</sub>`
  );

  // カスタムポーズ記法: [pause:500ms] → <break>タグ
  processedText = processedText.replace(
    /\[pause:(\d+)ms\]/g,
    '<break time="$1ms"/>'
  );

  // 読点（、）のポーズを300msに統一
  processedText = processedText.replace(/、/g, '、<break time="300ms"/>');

  // 矢印（→）のポーズを200msに
  processedText = processedText.replace(/→/g, '→<break time="200ms"/>');

  // コロン（：）のポーズを200msに
  processedText = processedText.replace(/：/g, '：<break time="200ms"/>');

  // 三点リーダー（…）→ 読点と同じ扱い（、と同じポーズ長）
  processedText = processedText.replace(/…/g, '、');

  // 感嘆符（！）→ 読点と同じ扱い（短いポーズに統一）
  processedText = processedText.replace(/！/g, '、');

  // 疑問符（？）→読点（、）に置換してTTSに送る
  // ？の後のTTS自然ポーズが長すぎるため、、と同じ長さのポーズにする
  // 字幕テキストには影響なし（SSMLのみの変更）
  processedText = processedText.replace(/？/g, '、');

  // 鉤括弧の引用助詞「と」の前に150msのポーズを挿入（聞き取り改善）
  processedText = processedText.replace(/」と/g, '」<break time="150ms"/>と');

  // 隣接する鉤括弧（」「）に200msのポーズを挿入
  processedText = processedText.replace(/」「/g, '」<break time="200ms"/>「');

  // 中黒（・）に150msのポーズを挿入
  processedText = processedText.replace(/・/g, '・<break time="150ms"/>');

  // prosody（速度・ピッチ・音量）
  const prosodyContent = `<prosody rate="${rate}" pitch="${pitch}" volume="+15%">
      ${processedText}
    </prosody>`;

  // スタイルあり: <mstts:express-as> でくるむ
  const voiceContent = style
    ? `<mstts:express-as style="${style}" styledegree="${degree}">
      ${prosodyContent}
    </mstts:express-as>`
    : prosodyContent;

  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis"
    xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="ja-JP">
  <voice name="${voice}">
    ${voiceContent}
  </voice>
</speak>`;
}

/**
 * Azure Speech API で音声合成
 * Bearer token を使用（401時は呼び出し元でトークン再取得）
 */
async function synthesizeSpeech(text, voice, rate, pitch, token, style = null, degree = "1.0") {
  const ssml = buildSSML(text, voice, rate, pitch, style, degree);

  return new Promise((resolve, reject) => {
    const options = {
      hostname: `${AZURE_REGION}.tts.speech.microsoft.com`,
      path: "/cognitiveservices/v1",
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-24khz-160kbitrate-mono-mp3",
        "User-Agent": "remotion-training-video",
      },
    };

    const req = https.request(options, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        if (res.statusCode === 200) {
          resolve(Buffer.concat(chunks));
        } else {
          const body = Buffer.concat(chunks).toString();
          reject(new Error(`音声合成失敗: ${res.statusCode} ${body}`));
        }
      });
    });
    req.on("error", reject);
    req.write(ssml);
    req.end();
  });
}

// ========================================
// 台本パーサー
// ========================================

/**
 * 表示テキストから読み仮名記法 {漢字|よみがな} を除去して表示用文字列を返す
 * 例: {型|カタ} → 型, {！|} → ！（表示はそのまま、読み上げから除去）
 */
function stripReadingHints(text) {
  return text
    .replace(/\{([^|]+)\|[^}]*\}/g, "$1")
    .replace(/\[pause:\d+ms\]/g, ""); // ポーズタグを表示テキストから除去
}

/**
 * 台本テキストをパースしてテロップ単位に分割
 *
 * フォーマット:
 *   - 1行 = 1テロップ（1行表示）
 *   - 連続する鉤括弧行 = 2行テロップとして結合
 *   - 空行 = スライド区切り
 *   - # で始まる行 = コメント（無視）
 *   - {漢字|よみがな} = 読み仮名指定
 *   - [pause:500ms] = ポーズ挿入
 *
 * 例:
 *   本日の研修にようこそ
 *   この研修では、基本的な業務フローについて学びます
 *
 *   「報告・連絡・相談」
 *   いわゆるホウレンソウについて説明します
 */
function parseScript(content) {
  const lines = content.split("\n");
  const entries = [];
  let slideIndex = 0;
  let hasSlideComments = false;
  let i = 0;

  // 先にスライドコメントがあるか確認
  for (const l of lines) {
    if (/^#\s*-*\s*スライド\s*\d+/i.test(l.trim())) {
      hasSlideComments = true;
      break;
    }
  }

  // スライドコメントがない場合は従来通り空行でスライド区切り
  if (!hasSlideComments) {
    slideIndex = 1;
  }

  while (i < lines.length) {
    const line = lines[i].trim();

    // 空行
    if (line === "") {
      if (!hasSlideComments) {
        slideIndex++;
      }
      i++;
      continue;
    }

    // コメント行: スライド番号コメントを検出
    // 対応パターン: "#スライド1", "# スライド 1", "# --- スライド 1 ---", "#slide1" 等
    if (line.startsWith("#")) {
      const slideMatch = line.match(/^#\s*-*\s*スライド\s*(\d+)/i);
      if (slideMatch) {
        slideIndex = parseInt(slideMatch[1]);
      }
      i++;
      continue;
    }

    // + プレフィックス = 直前テロップと2行結合して同時表示
    if (line.startsWith("+") && entries.length > 0) {
      const continuation = line.slice(1).trim();
      const prev = entries[entries.length - 1];
      // 表示テキスト: 読み仮名記法を除去して表示用テキストに追加
      prev.text = prev.text + "\n" + stripReadingHints(continuation);
      // TTS合成テキストにも連結（100msポーズ挿入、読み仮名記法はそのまま）
      prev.speakText = prev.speakText + "[pause:100ms]" + continuation;
      i++;
      continue;
    }

    // 通常: 1行テロップとして処理（表示用テキストは読み仮名記法を除去）
    entries.push({
      text: stripReadingHints(line),
      lines: 1,
      slideIndex,
      speakText: line,
    });
    i++;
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
// MP3結合（シンプルな連結）
// ========================================

function concatMP3Buffers(buffers, gapDuration = 0.3) {
  // MP3は単純にバイナリ連結可能
  // ギャップ用の無音MP3は別途生成が理想だが、
  // シンプルに連結して後からタイムスタンプで調整
  return Buffer.concat(buffers);
}

// ========================================
// メイン処理
// ========================================

async function main() {
  console.log("🎙️  Azure Speech TTS 音声生成ツール");
  console.log(`   ボイス: ${voiceName}`);
  console.log(`   速度: ${speakingRate}`);
  console.log(`   ピッチ: ${speakingPitch}`);
  console.log(`   スタイル: ${speakingStyle || "なし"} (degree: ${styleDegree})`);
  console.log("");

  // 環境変数チェック
  if (!AZURE_KEY) {
    console.error("❌ 環境変数 AZURE_SPEECH_KEY が設定されていません");
    console.error("");
    console.error("設定方法:");
    console.error("  export AZURE_SPEECH_KEY=your_key_here");
    console.error("  export AZURE_SPEECH_REGION=japaneast");
    console.error("");
    console.error("Azure Speech Serviceの無料枠: 月50万文字まで無料");
    console.error("https://azure.microsoft.com/ja-jp/products/ai-services/speech-services/");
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

  // 2. Azure認証トークン取得
  console.log("🔑 Azure認証トークン取得中...");
  let currentToken = await getAccessToken();
  console.log("✅ トークン取得完了");

  // 3. 句読点のない連続行をグループ化して一括合成
  //    行末が句読点（、。！？）で終わらない場合、次の行と連結してTTS合成する
  //    行間に0.1秒のポーズを挟み、その既知の長さでタイミングを正確に割り振る
  const GROUP_GAP_MS = 100; // グループ内の行間ポーズ（ms）
  const audioBuffers = [];
  let currentTime = 0;

  // 連続する行をグループ化（同一スライド内で行末に句読点がない行は次と結合）
  const groups = [];
  let gi = 0;
  while (gi < entries.length) {
    const group = [entries[gi]];
    while (
      gi + group.length < entries.length &&
      entries[gi + group.length].slideIndex === entries[gi].slideIndex &&
      !/[、。！？]$/.test(group[group.length - 1].speakText.replace(/\s+$/, "")) &&
      !/」と$/.test(group[group.length - 1].speakText.replace(/\s+$/, ""))
    ) {
      group.push(entries[gi + group.length]);
    }
    groups.push(group);
    gi += group.length;
  }

  for (const group of groups) {
    // グループ内の行を連結してTTS合成
    // 前エントリが」終わり・次エントリが「始まりの場合は200ms、それ以外は100ms
    let combinedText = group[0].speakText;
    for (let k = 1; k < group.length; k++) {
      const prevText = group[k - 1].speakText.trim();
      const currText = group[k].speakText.trim();
      const pauseMs = (prevText.endsWith("」") && currText.startsWith("「")) ? 200 : GROUP_GAP_MS;
      combinedText += `[pause:${pauseMs}ms]` + group[k].speakText;
    }
    const firstIdx = entries.indexOf(group[0]);
    console.log(
      `🔊 [${firstIdx + 1}${group.length > 1 ? `-${firstIdx + group.length}` : ""}/${entries.length}] 合成中: ${group[0].speakText.substring(0, 40)}...`
    );

    // レートリミット・トークン期限切れ対策: 最大8回リトライ（指数バックオフ）
    let audioBuffer = null;
    const MAX_RETRIES = 8;
    const RETRY_WAITS = [3, 5, 10, 15, 20, 30, 45]; // 秒
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        audioBuffer = await synthesizeSpeech(
          combinedText,
          voiceName,
          speakingRate,
          speakingPitch,
          currentToken,
          speakingStyle,
          styleDegree
        );
        break; // 成功したらループ脱出
      } catch (err) {
        if (err.message.includes("429") && attempt < MAX_RETRIES) {
          const waitSec = RETRY_WAITS[attempt - 1] || 45;
          console.log(`⏳ レートリミット(429): ${waitSec}秒後にリトライ... (${attempt}/${MAX_RETRIES - 1})`);
          await new Promise((r) => setTimeout(r, waitSec * 1000));
        } else if (err.message.includes("401") && attempt < MAX_RETRIES) {
          // トークン期限切れ → 再取得してリトライ
          console.log(`🔑 トークン期限切れ: 再取得中... (${attempt}/${MAX_RETRIES - 1})`);
          currentToken = await getAccessToken();
        } else {
          console.error(`❌ グループ合成に失敗(${attempt}回試行): ${err.message}`);
          audioBuffer = null;
          break;
        }
      }
    }

    if (audioBuffer) {
      // music-metadata で実際の MP3 再生時間を取得
      const meta = await parseBuffer(audioBuffer, { mimeType: "audio/mpeg" });
      const totalDuration = meta.format.duration ?? audioBuffer.length / (128 * 1000 / 8);

      // タイミング割り振り:
      //   合計時間 - 既知のポーズ時間 = 発話時間 → 文字数比例で各エントリに分配
      const totalGapSec = (group.length - 1) * GROUP_GAP_MS / 1000;
      const speechDuration = totalDuration - totalGapSec;
      const totalChars = group.reduce((sum, e) => sum + e.speakText.length, 0);
      let groupTime = currentTime;
      for (let j = 0; j < group.length; j++) {
        const entry = group[j];
        const ratio = entry.speakText.length / totalChars;
        const entryDuration = speechDuration * ratio;
        entry.startTime = groupTime;
        if (j < group.length - 1) {
          // ポーズ分もこのエントリの表示時間に含める（テロップが消えないように）
          entry.endTime = groupTime + entryDuration + GROUP_GAP_MS / 1000;
        } else {
          entry.endTime = groupTime + entryDuration;
        }
        groupTime = entry.endTime;
      }

      audioBuffers.push(audioBuffer);
      currentTime = groupTime;
    } else {
      // フォールバック: 推定時間を使用（リトライ全滅時のみ）
      for (const entry of group) {
        const estimatedDuration = entry.speakText.length * 0.15;
        entry.startTime = currentTime;
        entry.endTime = currentTime + estimatedDuration;
        currentTime = entry.endTime;
      }
    }

    // API レートリミット対策: 呼び出し間隔を長めに (2秒)
    await new Promise((r) => setTimeout(r, 2000));
  }

  // 4. MP3結合・保存
  fs.mkdirSync(outputDir, { recursive: true });
  const combinedAudio = concatMP3Buffers(audioBuffers);
  const mp3Path = path.join(outputDir, "narration.mp3");
  fs.writeFileSync(mp3Path, combinedAudio);
  console.log(`✅ 音声ファイル保存: ${mp3Path} (${(combinedAudio.length / 1024 / 1024).toFixed(1)}MB)`);

  // 5. SRT生成・保存
  const srtContent = generateSRT(entries);
  const srtPath = path.join(outputDir, "narration.srt");
  fs.writeFileSync(srtPath, srtContent, "utf-8");
  console.log(`✅ SRTファイル保存: ${srtPath}`);

  // 6. スライドマッピング自動生成
  //    script.txt の「# --- スライド N ---」コメントに基づいてマッピングを生成
  //    docxで「#スライド1」等と記載しておけば自動的に正しいマッピングになる
  const slideGroups = {};
  entries.forEach((entry, i) => {
    if (!slideGroups[entry.slideIndex]) {
      slideGroups[entry.slideIndex] = { start: i + 1, end: i + 1 };
    } else {
      slideGroups[entry.slideIndex].end = i + 1;
    }
  });

  // script.txtからスライドコメントのnote情報を抽出
  const slideNotes = {};
  const scriptLines = scriptContent.split("\n");
  for (const l of scriptLines) {
    const noteMatch = l.trim().match(/^#\s*-*\s*スライド\s*(\d+)\s*-*\s*(.*)/i);
    if (noteMatch) {
      const noteText = noteMatch[2].replace(/^[\s-]+|[\s-]+$/g, "").trim();
      slideNotes[parseInt(noteMatch[1])] = noteText || `スライド${noteMatch[1]}`;
    }
  }

  // slides/ フォルダがあればマッピング生成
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
      note: slideNotes[Number(key)] || `スライド${i + 1}`,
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
  console.log(`   ボイス: ${voiceName}`);
  console.log(`\n次のステップ:`);
  console.log(`   node scripts/generate-composition.mjs   → Remotionデータ生成`);
  console.log(`   npx remotion render TrainingVideo out/video.mp4   → MP4書き出し`);
}

main().catch((err) => {
  console.error("❌ エラー:", err.message);
  process.exit(1);
});
