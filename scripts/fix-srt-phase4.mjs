#!/usr/bin/env node
/**
 * fix-srt-phase4.mjs
 *
 * Phase 4 SRT修正:
 * 1. #93 を句読点で2つに分割
 * 2. #187 を句読点で2つに分割
 * 3. ？付近で終わるエントリのendTimeを0.6秒短縮
 * 4. 番号振り直し
 */

import fs from "fs";

const SRT_PATH = "./input/narration.srt";
const srtContent = fs.readFileSync(SRT_PATH, "utf-8");

// SRTパーサー
function parseSRT(content) {
  const entries = [];
  const blocks = content.trim().split(/\n\n+/);
  for (const block of blocks) {
    const lines = block.trim().split("\n");
    if (lines.length < 3) continue;
    const index = parseInt(lines[0], 10);
    const [startStr, endStr] = lines[1].split(" --> ");
    const text = lines.slice(2).join("\n");
    entries.push({
      index,
      start: parseTimecode(startStr.trim()),
      end: parseTimecode(endStr.trim()),
      text,
    });
  }
  return entries;
}

function parseTimecode(tc) {
  const [hms, ms] = tc.split(",");
  const [h, m, s] = hms.split(":").map(Number);
  return h * 3600 + m * 60 + s + parseInt(ms, 10) / 1000;
}

function formatTimecode(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.round((seconds % 1) * 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

let entries = parseSRT(srtContent);
console.log(`読み込み: ${entries.length} エントリ`);

// --- 1. #93 分割 ---
const idx93 = entries.findIndex((e) => e.index === 93);
if (idx93 >= 0) {
  const e = entries[idx93];
  const periodIdx = e.text.indexOf("。");
  if (periodIdx >= 0 && periodIdx < e.text.length - 1) {
    const text1 = e.text.slice(0, periodIdx + 1);
    const text2 = e.text.slice(periodIdx + 1);
    const totalLen = e.text.length;
    const ratio1 = text1.length / totalLen;
    const duration = e.end - e.start;
    const splitTime = e.start + duration * ratio1;

    entries.splice(idx93, 1, {
      index: 0,
      start: e.start,
      end: splitTime,
      text: text1,
    }, {
      index: 0,
      start: splitTime,
      end: e.end,
      text: text2,
    });
    console.log(`#93 分割: "${text1}" / "${text2}" (分割点: ${formatTimecode(splitTime)})`);
  }
}

// --- 2. #187 分割 (旧番号、現在位置はずれている) ---
const idx187 = entries.findIndex(
  (e) => e.text === "いよいよ最後の第5章です。本研修の総まとめとして、"
);
if (idx187 >= 0) {
  const e = entries[idx187];
  const periodIdx = e.text.indexOf("。");
  if (periodIdx >= 0 && periodIdx < e.text.length - 1) {
    const text1 = e.text.slice(0, periodIdx + 1);
    const text2 = e.text.slice(periodIdx + 1);
    const totalLen = e.text.length;
    const ratio1 = text1.length / totalLen;
    const duration = e.end - e.start;
    const splitTime = e.start + duration * ratio1;

    entries.splice(idx187, 1, {
      index: 0,
      start: e.start,
      end: splitTime,
      text: text1,
    }, {
      index: 0,
      start: splitTime,
      end: e.end,
      text: text2,
    });
    console.log(`#187 分割: "${text1}" / "${text2}" (分割点: ${formatTimecode(splitTime)})`);
  }
}

// --- 3. ？付近で終わるエントリのendTimeを0.6秒短縮 ---
const TRIM_SECONDS = 0.6;
// テキスト末尾が ？」 + 任意の助詞(と/、/等)で終わるパターン
const questionEndPattern = /？」[との、]*$/;

for (let i = 0; i < entries.length - 1; i++) {
  const e = entries[i];
  if (questionEndPattern.test(e.text)) {
    const originalEnd = e.end;
    const newEnd = e.end - TRIM_SECONDS;
    // endTimeがstartTimeを下回らないようにガード
    if (newEnd > e.start + 0.5) {
      e.end = newEnd;
      // 次のエントリのstartTimeも前倒し
      entries[i + 1].start = newEnd;
      console.log(
        `？短縮: "${e.text.slice(-20)}" ${formatTimecode(originalEnd)} → ${formatTimecode(newEnd)} (-${TRIM_SECONDS}s)`
      );
    }
  }
}

// --- 4. 番号振り直し + SRT出力 ---
const output = entries
  .map((e, i) => {
    return `${i + 1}\n${formatTimecode(e.start)} --> ${formatTimecode(e.end)}\n${e.text}`;
  })
  .join("\n\n");

fs.writeFileSync(SRT_PATH, output + "\n", "utf-8");
console.log(`\n出力: ${entries.length} エントリ → ${SRT_PATH}`);
