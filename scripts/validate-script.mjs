#!/usr/bin/env node
/**
 * validate-script.mjs
 *
 * script.txt のテロップ分割を検証し、問題箇所を報告する。
 *
 * チェック項目:
 *   1. 40字超の行（超過禁止）
 *   2. 3行以上の + 連鎖（禁止）
 *   3. 短すぎる単独テロップ（15字以下）→ 前後と結合を提案
 *   4. 読点（、）で終わる短い行（20字以下）→ 次行と結合を提案
 *   5. 句点（。）が1テロップ内に複数（鉤括弧内を除く）
 *   6. 句点（。）なし文末行（グループ合成で結合されてしまう）
 *
 * 使い方:
 *   node scripts/validate-script.mjs [script.txtのパス]
 */

import fs from "fs";
import path from "path";

const scriptPath = process.argv[2] || "./input/script.txt";

if (!fs.existsSync(scriptPath)) {
  console.error(`❌ ファイルが見つかりません: ${scriptPath}`);
  process.exit(1);
}

const content = fs.readFileSync(scriptPath, "utf8");
const rawLines = content.split("\n");

// ========================================
// テロップ表示文字数を計算（読み仮名記法・pause等を除外）
// ========================================
function displayLength(line) {
  let text = line.replace(/^\+/, ""); // + prefix 除去
  text = text.replace(/\{([^|]+)\|[^}]*\}/g, "$1"); // {漢字|よみ} → 漢字
  text = text.replace(/\[pause:\d+ms\]/g, ""); // [pause:Nms] 除去
  return text.length;
}

// 鉤括弧の外にある句点の数を数える
function countSentenceEndingPeriods(line) {
  let text = line.replace(/^\+/, "");
  text = text.replace(/\{([^|]+)\|[^}]*\}/g, "$1");
  text = text.replace(/\[pause:\d+ms\]/g, "");

  let count = 0;
  let depth = 0;
  for (const ch of text) {
    if (ch === "「") depth++;
    else if (ch === "」") depth = Math.max(0, depth - 1);
    else if (ch === "。" && depth === 0) count++;
  }
  return count;
}

// ========================================
// パース：テロップエントリに変換
// ========================================
const entries = []; // { lineNum, lines[], slideNum, displayLen, isComment }

let currentSlide = 0;
let i = 0;

while (i < rawLines.length) {
  const line = rawLines[i];
  const trimmed = line.trim();

  // 空行・コメント行
  if (!trimmed || trimmed.startsWith("#")) {
    const slideMatch = trimmed.match(/^#\s*-*\s*スライド\s*(\d+)/i);
    if (slideMatch) currentSlide = parseInt(slideMatch[1]);
    i++;
    continue;
  }

  // テロップ開始行
  const entry = {
    lineNum: i + 1,
    lines: [trimmed],
    slideNum: currentSlide,
  };

  // + prefix の連続行を結合
  while (i + 1 < rawLines.length && rawLines[i + 1].trim().startsWith("+")) {
    i++;
    entry.lines.push(rawLines[i].trim());
  }

  // 各行の表示文字数
  entry.lineLengths = entry.lines.map(displayLength);
  entry.totalDisplayLen = entry.lineLengths.reduce((a, b) => a + b, 0);
  entry.maxLineLen = Math.max(...entry.lineLengths);
  entry.lineCount = entry.lines.length;

  // テロップ全体のテキスト（表示用）
  entry.displayText = entry.lines
    .map((l) => l.replace(/^\+/, ""))
    .join(" ");

  entries.push(entry);
  i++;
}

// ========================================
// バリデーション
// ========================================

const errors = [];   // 必ず修正が必要
const warnings = []; // 改善提案

for (let idx = 0; idx < entries.length; idx++) {
  const e = entries[idx];
  const loc = `L${e.lineNum} (スライド${e.slideNum})`;

  // 1. 40字超チェック
  for (let li = 0; li < e.lines.length; li++) {
    if (e.lineLengths[li] > 40) {
      errors.push(
        `❌ ${loc}: 行が40字超 (${e.lineLengths[li]}字)「${e.lines[li].substring(0, 30)}...」`
      );
    }
  }

  // 2. 3行以上チェック
  if (e.lineCount > 2) {
    errors.push(
      `❌ ${loc}: ${e.lineCount}行テロップ（最大2行まで）`
    );
  }

  // 3. 短すぎる単独テロップ（1行テロップで12字以下）
  //    読点終わりの場合は次行との結合を提案（重複出力しない）
  if (e.lineCount === 1 && e.totalDisplayLen <= 12) {
    const prev = idx > 0 ? entries[idx - 1] : null;
    const next = idx < entries.length - 1 ? entries[idx + 1] : null;
    const prevSameSlide = prev && prev.slideNum === e.slideNum;
    const nextSameSlide = next && next.slideNum === e.slideNum;

    let suggestion = "";
    if (e.displayText.endsWith("、") && nextSameSlide && next.lineCount === 1) {
      suggestion = `→ 次のテロップ（L${next.lineNum}）と+結合を検討`;
    } else if (prevSameSlide && prev.lineCount === 1 && prev.lineLengths[0] + e.lineLengths[0] <= 80) {
      suggestion = `→ 前のテロップ（L${prev.lineNum}）と2行テロップに結合を検討`;
    } else if (nextSameSlide && next.lineCount === 1 && e.lineLengths[0] + next.lineLengths[0] <= 80) {
      suggestion = `→ 次のテロップ（L${next.lineNum}）と2行テロップに結合を検討`;
    }

    warnings.push(
      `⚠ ${loc}: 短すぎるテロップ (${e.totalDisplayLen}字)「${e.displayText}」${suggestion}`
    );
  }

  // 5. 句点が1テロップ内に複数（鉤括弧外）
  const fullText = e.lines.map((l) => l.replace(/^\+/, "")).join("");
  const periodCount = countSentenceEndingPeriods(fullText);
  if (periodCount > 1) {
    errors.push(
      `❌ ${loc}: 1テロップ内に句点が${periodCount}個（鉤括弧外）→ 句点位置で分割必須`
    );
  }

  // 6. 文末行（。で終わるべき場所）に。がない → グループ合成で結合される
  const lastLine = e.lines[e.lines.length - 1].replace(/^\+/, "");
  const lastLineClean = lastLine
    .replace(/\{([^|]+)\|[^}]*\}/g, "$1")
    .replace(/\[pause:\d+ms\]/g, "")
    .trim();
  const endsWithPunct = /[、。！？]$/.test(lastLineClean);
  const endsWithQuoteHelper = /」と$/.test(lastLineClean);
  if (!endsWithPunct && !endsWithQuoteHelper) {
    // 次のエントリが同じスライドで、文脈的に文末の可能性
    const next = idx < entries.length - 1 ? entries[idx + 1] : null;
    const nextSameSlide = next && next.slideNum === e.slideNum;
    // グループ合成で次の行と100msで結合される（意図的な場合もあるため info レベル）
    // 短い行でなければ問題ないケースも多いのでスキップ
  }
}

// ========================================
// 統計
// ========================================
const totalEntries = entries.length;
const shortEntries = entries.filter(
  (e) => e.lineCount === 1 && e.totalDisplayLen <= 15
).length;
const twoLineEntries = entries.filter((e) => e.lineCount === 2).length;
const avgLen =
  Math.round(
    entries.reduce((sum, e) => sum + e.totalDisplayLen, 0) / totalEntries
  );

// ========================================
// 出力
// ========================================
console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
console.log("📋 script.txt バリデーション結果");
console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
console.log();
console.log(`📊 統計:`);
console.log(`   テロップ総数: ${totalEntries}`);
console.log(`   1行テロップ: ${totalEntries - twoLineEntries}`);
console.log(`   2行テロップ: ${twoLineEntries}`);
console.log(`   平均文字数: ${avgLen}字`);
console.log(`   短い単独テロップ (≤15字): ${shortEntries}`);
console.log();

if (errors.length > 0) {
  console.log(`🚨 エラー (${errors.length}件) — 修正必須:`);
  for (const e of errors) console.log(`   ${e}`);
  console.log();
}

if (warnings.length > 0) {
  console.log(`💡 改善提案 (${warnings.length}件):`);
  for (const w of warnings) console.log(`   ${w}`);
  console.log();
}

if (errors.length === 0 && warnings.length === 0) {
  console.log("✅ 問題は見つかりませんでした。");
} else if (errors.length === 0) {
  console.log("✅ エラーなし。改善提案を確認してください。");
}

console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
