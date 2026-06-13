import React from "react";
import { useCurrentFrame, useVideoConfig, interpolate, Easing } from "remotion";

/**
 * ページ捲りトランジション
 * CSS 3D transformを使って、スライド切り替え時に
 * 左側を軸にページが捲れるようなアニメーションを実現
 */
export const PageTurnTransition = ({
  children,
  direction = "forward", // "forward" | "backward"
  durationInFrames = 20,
  progress: externalProgress,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // 外部からprogressを渡すか、内部フレームで計算
  const progress =
    externalProgress !== undefined
      ? externalProgress
      : interpolate(frame, [0, durationInFrames], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.inOut(Easing.cubic),
        });

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        perspective: 2000,
        perspectiveOrigin: "50% 50%",
      }}
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          transformOrigin: direction === "forward" ? "left center" : "right center",
          transform: `rotateY(${interpolate(
            progress,
            [0, 1],
            [0, direction === "forward" ? -180 : 180]
          )}deg)`,
          backfaceVisibility: "hidden",
        }}
      >
        {children}
      </div>
    </div>
  );
};

/**
 * シンプルなクロスフェードトランジション（代替用）
 */
export const CrossFadeTransition = ({ progress, children }) => {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        opacity: interpolate(progress, [0, 0.5, 1], [1, 0.3, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        }),
      }}
    >
      {children}
    </div>
  );
};
