// SRTファイルをパースしてテロップデータに変換するユーティリティ

/**
 * SRTタイムコード → 秒に変換
 * "00:00:01,500" → 1.5
 */
export function parseTimecode(tc) {
  const [h, m, rest] = tc.split(":");
  const [s, ms] = rest.split(",");
  return parseInt(h) * 3600 + parseInt(m) * 60 + parseInt(s) + parseInt(ms) / 1000;
}

/**
 * SRTテキストをパースして配列に変換
 * 各エントリ: { index, startTime, endTime, text, lines }
 * - lines: 1 or 2（テロップの行数）
 */
export function parseSRT(srtContent) {
  const blocks = srtContent.trim().split(/\n\s*\n/);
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
      lines: textLines.length, // 1行 or 2行（3行以上は来ない前提）
    };
  });
}

/**
 * 秒 → フレーム番号に変換
 */
export function secondsToFrames(seconds, fps) {
  return Math.round(seconds * fps);
}

/**
 * SRTデータをRemotion用のフレームベースデータに変換
 */
export function srtToFrameData(subtitles, fps) {
  return subtitles.map((sub) => ({
    ...sub,
    startFrame: secondsToFrames(sub.startTime, fps),
    endFrame: secondsToFrames(sub.endTime, fps),
  }));
}
