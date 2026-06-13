import React from "react";
import { useCurrentFrame } from "remotion";

/**
 * 特定字幕の手動改行位置オーバーライド
 * key: SRT字幕テキスト（完全一致）, value: 改行位置（text.slice(0, pos) | text.slice(pos)）
 */
const breakOverrides = new Map([
  // 1:14頃 SRT12: 「として」→改行→「扱うため」
  ["本研修では、AIをそのような「優秀な右腕」として扱うためのパラダイムシフトを体験していただきます。", 24],

  // 2:55頃 SRT30: 「ための」→改行→「具体的な」
  ["この研修を通じて、皆さんは「AIに考えさせる」ための具体的なテクニックを学びます。", 26],

  // 6:21頃 SRT67: 「文脈へと」→改行→「AIを誘導」
  ["確率の海の中から、より専門的で特殊な文脈へとAIを誘導してあげる必要があります。", 22],

  // 11:59頃 SRT123: 「のか」」→改行→「という前提条件」
  ["AIに考えさせるためには、「あなたは誰で、どんな状況に置かれているのか」という前提条件の解像度を極限まで上げる必要があります。", 36],

  // 18:17頃 SRT185: 「第4章の最後は」→改行→「「回答の評価と」
  ["第4章の最後は「回答の評価とフィードバックによる出力結果の最適化ループ」です。", 7],

  // 22:08頃 SRT224: 「として」→改行→「スケジュール帳に」
  ["あえて「自分一人では考えず、AIと対話するだけの時間」としてスケジュール帳にブロックして確保してみてください。", 30],

  // 23:02頃 SRT232: 「ではなく」→改行→「「思考のパートナー」」
  ["しかし、毎日少しずつでもAIを「作業の代行者」ではなく「思考のパートナー」として使う経験を積むことで、", 27],
]);

/**
 * 長い行を日本語として自然な区切り位置で改行する
 *
 * 優先順位:
 *  P0: 文中の「。」で必ず分割（文境界）
 *  P1: 「、」（読点）中点に最も近いもの
 *  P2: 鉤括弧パターン（」＋助詞 or 「の前）
 *  P3: 「のか」＋「と」（名詞節の終わり）
 *  P4: 強助詞「は」「が」「を」
 *  P5: 「て」（補助動詞の前を除く）
 *  P6: 弱助詞「に」「で」「も」「の」
 *  P7: 中点フォールバック
 *
 * ルール:
 *  - 「という」「である」は分割しない
 *  - 改行位置は全体の25%〜75%に限定
 */
function insertNaturalBreak(text, maxChars = 38) {
  // オーバーライドチェック
  if (breakOverrides.has(text)) {
    const bp = breakOverrides.get(text);
    return text.slice(0, bp) + "\n" + text.slice(bp);
  }

  // P0: 文中の「。」→ 常に文境界で分割（末尾の「。」は除く）
  const periodIdx = text.indexOf("。");
  if (periodIdx >= 0 && periodIdx < text.length - 1) {
    return text.slice(0, periodIdx + 1) + "\n" + text.slice(periodIdx + 1);
  }

  if (text.length <= maxChars) return text;

  const len = text.length;
  const lo = Math.floor(len * 0.25);
  const hi = Math.floor(len * 0.75);
  const mid = Math.floor(len / 2);

  // 中点に最も近い、述語を満たす位置を返す
  function findNearest(pred) {
    let best = -1;
    let bestDist = Infinity;
    for (let i = lo; i <= hi; i++) {
      if (pred(i)) {
        const dist = Math.abs(i - mid);
        if (dist < bestDist) {
          bestDist = dist;
          best = i;
        }
      }
    }
    return best;
  }

  // P1: 読点「、」
  let pos = findNearest((i) => text[i] === "、");
  if (pos >= 0) return text.slice(0, pos + 1) + "\n" + text.slice(pos + 1);

  // P2: 鉤括弧パターン
  const bracketCandidates = [];
  const trailingParticles = "はがをにでものへと";
  for (let i = lo; i <= hi; i++) {
    if (text[i] === "」") {
      let end = i + 1;
      while (end < len && trailingParticles.includes(text[end])) {
        // 「という」を分割しない（と＋い）
        if (text[end] === "と" && text[end + 1] === "い") break;
        // 「である」を分割しない（で＋あ）
        if (text[end] === "で" && text[end + 1] === "あ") break;
        end++;
      }
      bracketCandidates.push(end);
    }
    if (text[i] === "「" && i > 0) {
      bracketCandidates.push(i);
    }
  }
  const validBracket = bracketCandidates.filter((p) => p >= lo && p <= hi);
  if (validBracket.length > 0) {
    validBracket.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
    const bp = validBracket[0];
    return text.slice(0, bp) + "\n" + text.slice(bp);
  }

  // P3: 「のかと」（名詞節・間接疑問の終わり）
  pos = findNearest(
    (i) => text[i] === "の" && text[i + 1] === "か" && text[i + 2] === "と"
  );
  if (pos >= 0) return text.slice(0, pos + 2) + "\n" + text.slice(pos + 2);

  // P4: 強助詞「は」「が」「を」
  const strongP = new Set(["は", "が", "を"]);
  pos = findNearest((i) => strongP.has(text[i]));
  if (pos >= 0) return text.slice(0, pos + 1) + "\n" + text.slice(pos + 1);

  // P5: 「て」（補助動詞「ている」「ていく」「てくる」等の前を除く）
  const teHelper = new Set(["い", "く", "き", "お", "あ", "し"]);
  pos = findNearest(
    (i) => text[i] === "て" && !teHelper.has(text[i + 1])
  );
  if (pos >= 0) return text.slice(0, pos + 1) + "\n" + text.slice(pos + 1);

  // P6: 弱助詞「に」「で」「も」「の」
  const weakP = new Set(["に", "で", "も", "の"]);
  pos = findNearest((i) => weakP.has(text[i]));
  if (pos >= 0) return text.slice(0, pos + 1) + "\n" + text.slice(pos + 1);

  // P7: 中点フォールバック
  return text.slice(0, mid) + "\n" + text.slice(mid);
}

/**
 * テロップコンポーネント
 * - 下部に表示
 * - 1行: 単独ボックス（元の縦幅を維持）
 * - 2行(\n区切り): 1つの紺色ボックス内に2行を収める
 * - 長い単行は句点・助詞を基準に自動改行
 * - フェードなし（即時表示・即時非表示）
 */
export const Subtitle = ({ subtitles }) => {
  const frame = useCurrentFrame();

  const currentSub = subtitles.find(
    (sub) => frame >= sub.startFrame && frame < sub.endFrame
  );

  if (!currentSub) return null;

  // 既存の明示的な \n はそのまま使用。長い単行には自然な改行を挿入
  const rawText = currentSub.text;
  const processedText = rawText.includes("\n")
    ? rawText
    : insertNaturalBreak(rawText);

  const textLines = processedText.split("\n");
  const isMultiLine = textLines.length > 1;

  const baseStyle = {
    display: "inline-block",
    backgroundColor: "rgba(0, 48, 123, 0.85)",
    color: "#FFFFFF",
    fontSize: 46,
    fontFamily: '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif',
    fontWeight: 700,
    letterSpacing: "-0.01em",
    textShadow: "0px 3px 0px rgba(0,0,0,0.75)",
    borderRadius: "16px",
  };

  return (
    <div
      style={{
        position: "absolute",
        bottom: 27,
        left: 0,
        right: 0,
        zIndex: 10,
        textAlign: "center",
      }}
    >
      {isMultiLine ? (
        // 2行: 1つのボックス内に収める
        <span
          style={{
            ...baseStyle,
            padding: "12px 22px 14px",
            lineHeight: 1.25,
          }}
        >
          {textLines.map((line, i) => (
            <React.Fragment key={i}>
              {i > 0 && <br />}
              {line.replace(/。$/g, "")}
            </React.Fragment>
          ))}
        </span>
      ) : (
        // 1行: 元の上下幅を維持
        <div style={{ lineHeight: 1.8 }}>
          <span
            style={{
              ...baseStyle,
              padding: "14px 20px 16px",
              lineHeight: 1.05,
              maxWidth: 1860,
            }}
          >
            {textLines[0].replace(/。$/g, "")}
          </span>
        </div>
      )}
    </div>
  );
};
