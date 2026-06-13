// スライド（画面資料）とSRTエントリのマッピングを管理するユーティリティ

/**
 * スライドマッピング設定の型:
 * {
 *   slideFile: "01.jpg",        // 画面資料ファイル名
 *   startSubIndex: 1,           // このスライドが表示される最初のSRTインデックス
 *   endSubIndex: 5,             // このスライドが表示される最後のSRTインデックス
 * }
 *
 * これにより「スライド1はSRT字幕の1〜5番の間表示」といった指定が可能。
 * Claude Codeで台本を解析して自動生成することも可能。
 */

/**
 * マッピング設定からフレームベースのスライドタイムラインを生成
 */
export function buildSlideTimeline(mappings, subtitleFrameData) {
  return mappings.map((mapping) => {
    const startSub = subtitleFrameData.find(
      (s) => s.index === mapping.startSubIndex
    );
    const endSub = subtitleFrameData.find(
      (s) => s.index === mapping.endSubIndex
    );

    if (!startSub || !endSub) {
      console.warn(
        `Warning: subtitle index not found for slide ${mapping.slideFile}`
      );
      return null;
    }

    return {
      slideFile: mapping.slideFile,
      startFrame: startSub.startFrame,
      endFrame: endSub.endFrame,
      durationInFrames: endSub.endFrame - startSub.startFrame,
    };
  }).filter(Boolean);
}

/**
 * 自動マッピング: スライド枚数でSRTエントリを均等分割
 * 手動マッピングが不要な場合のフォールバック
 */
export function autoMapSlides(slideFiles, subtitleFrameData) {
  const totalSubs = subtitleFrameData.length;
  const totalSlides = slideFiles.length;
  const subsPerSlide = Math.ceil(totalSubs / totalSlides);

  return slideFiles.map((file, i) => {
    const startIdx = i * subsPerSlide;
    const endIdx = Math.min((i + 1) * subsPerSlide - 1, totalSubs - 1);
    return {
      slideFile: file,
      startSubIndex: subtitleFrameData[startIdx].index,
      endSubIndex: subtitleFrameData[endIdx].index,
    };
  });
}
