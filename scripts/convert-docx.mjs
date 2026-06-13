#!/usr/bin/env node
/**
 * convert-docx.mjs
 *
 * input/script.docx を input/script.txt に変換する。
 * mammoth を使ってテキストを抽出し、テロップ形式に整形。
 *
 * 使い方:
 *   node scripts/convert-docx.mjs [--input input/script.docx] [--output input/script.txt]
 *
 * 整形ルール:
 *   - 40文字超えの行 → 句読点（、。）で自然分割
 *   - 1〜2文字の孤立行 → 前の行に結合
 *   - 鉤括弧が途中で切れている → 次行と結合
 *   - 空行はスライド区切りとして保持
 */

import fs from "fs";
import path from "path";
import mammoth from "mammoth";

// 引数パース
const args = process.argv.slice(2);
const inputFile = args.includes("--input")
  ? args[args.indexOf("--input") + 1]
  : findDocxFile();
const outputFile = args.includes("--output")
  ? args[args.indexOf("--output") + 1]
  : "./input/script.txt";

function findDocxFile() {
  const inputDir = "./input";
  if (fs.existsSync(path.join(inputDir, "script.docx"))) {
    return path.join(inputDir, "script.docx");
  }
  // フォールバック: input/ 内の最初の .docx ファイル
  if (fs.existsSync(inputDir)) {
    const files = fs.readdirSync(inputDir).filter((f) => f.endsWith(".docx"));
    if (files.length > 0) return path.join(inputDir, files[0]);
  }
  return "./input/script.docx";
}

// ========================================
// テキスト整形ルール
// ========================================

const MAX_CHARS = 40;

/**
 * 40文字超えの行を句読点で分割する
 */
function splitLongLine(line) {
  if (line.length <= MAX_CHARS) return [line];

  const results = [];
  let current = "";

  for (let i = 0; i < line.length; i++) {
    current += line[i];
    const ch = line[i];

    // 句読点の後で分割（40文字に近い位置）
    if ((ch === "、" || ch === "。" || ch === "，" || ch === "．") && current.length >= MAX_CHARS * 0.6) {
      results.push(current.trim());
      current = "";
    }
  }

  if (current.trim()) {
    // 残りが長い場合はさらに分割（中点・読点等）
    if (current.trim().length > MAX_CHARS) {
      const rest = current.trim();
      // 強制分割: スペースや接続助詞付近
      const mid = Math.floor(rest.length / 2);
      // 中点付近で区切る
      let splitAt = mid;
      for (let i = mid; i >= mid - 10 && i >= 0; i--) {
        if ("・はがをにでもとやならばけれどしかしまた".includes(rest[i])) {
          splitAt = i + 1;
          break;
        }
      }
      results.push(rest.slice(0, splitAt).trim());
      if (rest.slice(splitAt).trim()) results.push(rest.slice(splitAt).trim());
    } else {
      results.push(current.trim());
    }
  }

  return results.filter((l) => l.length > 0);
}

/**
 * 1〜2文字の孤立行を前の行に結合する
 */
function mergeOrphanLines(lines) {
  const result = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // 空行はそのまま
    if (line === "") {
      result.push(line);
      continue;
    }
    // 1〜2文字の行 → 前の非空行に結合
    if (line.length <= 2 && result.length > 0) {
      // 最後の非空行を探す
      for (let j = result.length - 1; j >= 0; j--) {
        if (result[j] !== "") {
          result[j] = result[j] + line;
          break;
        }
      }
    } else {
      result.push(line);
    }
  }
  return result;
}

/**
 * 鉤括弧が途中で切れている行を修正する
 * 「から始まって」で終わっていない場合、次の行と結合
 */
function fixBrokenQuotes(lines) {
  const result = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === "") {
      result.push(line);
      continue;
    }

    // 鉤括弧が開いているが閉じていない
    const openCount = (line.match(/[「『]/g) || []).length;
    const closeCount = (line.match(/[」』]/g) || []).length;

    if (openCount > closeCount && i + 1 < lines.length && lines[i + 1] !== "") {
      // 次の行と結合
      const merged = line + lines[i + 1];
      result.push(merged);
      i++; // 次の行をスキップ
    } else {
      result.push(line);
    }
  }
  return result;
}

/**
 * 3行テロップのチェック（警告のみ）
 * generate-audio.mjs は最大2行を想定
 */
function checkThreeLineSubtitles(lines) {
  let consecutiveNonEmpty = 0;
  let warnings = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== "" && !lines[i].startsWith("#")) {
      consecutiveNonEmpty++;
      if (consecutiveNonEmpty >= 3) {
        warnings.push(`行${i + 1}: 3行以上のテロップ候補: "${lines[i]}"`);
      }
    } else {
      consecutiveNonEmpty = 0;
    }
  }
  return warnings;
}

// ========================================
// メイン処理
// ========================================

async function main() {
  console.log("📄 DOCX → script.txt 変換ツール");
  console.log(`   入力: ${inputFile}`);
  console.log(`   出力: ${outputFile}`);
  console.log("");

  if (!fs.existsSync(inputFile)) {
    console.error(`❌ DOCXファイルが見つかりません: ${inputFile}`);
    process.exit(1);
  }

  // 1. mammoth でテキスト抽出
  console.log("📖 DOCXテキスト抽出中...");
  const result = await mammoth.extractRawText({ path: inputFile });
  if (result.messages.length > 0) {
    result.messages.forEach((m) => console.warn(`   ⚠️  ${m.message}`));
  }

  const rawText = result.value;
  console.log(`✅ 抽出完了: ${rawText.length}文字`);

  // 2. 行に分割（\n, \r\n 両対応）
  let lines = rawText.split(/\r?\n/);

  // 3. 前後の空白除去
  lines = lines.map((l) => l.trim());

  // 4. 長い行を分割
  const expanded = [];
  for (const line of lines) {
    if (line === "" || line.startsWith("#")) {
      expanded.push(line);
    } else {
      const parts = splitLongLine(line);
      expanded.push(...parts);
    }
  }

  // 5. 鉤括弧の修正
  const fixedQuotes = fixBrokenQuotes(expanded);

  // 6. 孤立行の結合
  const merged = mergeOrphanLines(fixedQuotes);

  // 7. 末尾の連続空行を1つにまとめる
  const cleaned = [];
  let lastWasEmpty = false;
  for (const line of merged) {
    if (line === "") {
      if (!lastWasEmpty) cleaned.push(line);
      lastWasEmpty = true;
    } else {
      cleaned.push(line);
      lastWasEmpty = false;
    }
  }

  // 8. 3行テロップ警告
  const warnings = checkThreeLineSubtitles(cleaned);
  if (warnings.length > 0) {
    console.warn("\n⚠️  3行以上のテロップ候補（要確認）:");
    warnings.forEach((w) => console.warn(`   ${w}`));
  }

  // 9. ヘッダーコメント付与
  const header = `# 研修動画ナレーション台本
# ==========================================
# フォーマット:
#   - 1行 = 1テロップ（画面下部に1行表示）
#   - 鉤括弧の連続行 = 2行テロップとして自動結合
#   - 空行 = スライド切り替えポイント
#   - # = コメント（無視される）
#   - {漢字|よみがな} = 読み仮名指定
#   - [pause:500ms] = ポーズ（間）挿入
# ==========================================

`;

  const output = header + cleaned.join("\n");

  // 10. 書き出し
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, output, "utf-8");

  // 11. サマリー表示
  const contentLines = cleaned.filter((l) => l !== "" && !l.startsWith("#"));
  const longLines = contentLines.filter((l) => l.length > MAX_CHARS);

  console.log("\n📊 変換結果:");
  console.log(`   テロップ行数: ${contentLines.length}行`);
  console.log(`   40文字超えの行: ${longLines.length}行`);
  if (longLines.length > 0) {
    longLines.forEach((l) => console.warn(`   ⚠️  [${l.length}文字] ${l}`));
  }
  console.log(`\n✅ 書き出し完了: ${outputFile}`);
  console.log("\n--- script.txt の内容 ---");
  console.log(cleaned.join("\n"));
  console.log("--- end ---");
}

main().catch((err) => {
  console.error("❌ エラー:", err.message);
  process.exit(1);
});
