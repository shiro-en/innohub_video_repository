import React from "react";
import {
  useCurrentFrame,
  useVideoConfig,
  Img,
  interpolate,
  Easing,
  staticFile,
} from "remotion";

/**
 * スライド表示コンポーネント
 *
 * グラデーション＋曲線折り目のページカールトランジション
 *
 * 【工夫】
 *   1. 折り目ラインが自然なカーブを描く（直線でなく凸曲線）
 *   2. ページ裏面に旧スライドの薄い透かし（紙越しの透け感）
 *   3. カール部分のグラデーションが折り目位置に動的追従
 *   4. 折り目エッジのハイライト（光反射）
 *   5. 旧スライドの折り目近くの浮き上がり影（カーブに追従）
 *
 * 【レイヤー構成】
 *   Layer 1: 新スライド（底面・常に静止）
 *   Layer 2: 影（新スライド上に投影、カーブに追従）
 *   Layer 3: 旧スライド（折り目の右側 = 未捲れ部分）
 *   Layer 3b: 旧スライド上の折り目影（浮き上がり効果）
 *   Layer 4: ページ裏面（カール部分：紙グラデーション＋透かし）
 *   Layer 5: 折り目エッジのハイライト
 */

const TRANSITION_DURATION = 24; // 0.8秒（30fps）
const LEAD_FRAMES = 8; // スライド切替の8フレーム前からトランジション開始
const TILT_MAX = 0.06; // 折り目傾斜（底辺先行 6%）
const CURL_BASE_W = 0.14; // カール弧の基本幅（全幅の14%）
const FOLD_CURVE = 0.025; // 折り目のカーブ量（2.5%）
const N_PTS = 12; // カーブのポリゴン解像度

export const SlideDisplay = ({
  slideTimeline,
  transitionDuration = TRANSITION_DURATION,
}) => {
  const frame = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();

  // 現在のスライドを特定（タイムライン上）
  let timelineIndex = 0;
  for (let i = 0; i < slideTimeline.length; i++) {
    if (frame >= slideTimeline[i].startFrame) {
      timelineIndex = i;
    }
  }

  // トランジション検出（LEAD_FRAMES分先行開始）
  let isTransitioning = false;
  let currentSlide = slideTimeline[timelineIndex]; // ベーススライド
  let prevSlide = null; // 捲られるスライド
  let p = 0;

  for (let i = 1; i < slideTimeline.length; i++) {
    const transStart = slideTimeline[i].startFrame - LEAD_FRAMES;
    const elapsed = frame - transStart;
    if (elapsed >= 0 && elapsed < transitionDuration) {
      isTransitioning = true;
      currentSlide = slideTimeline[i]; // 新スライド（底面に表示）
      prevSlide = slideTimeline[i - 1]; // 旧スライド（捲られる）
      p = interpolate(elapsed, [0, transitionDuration], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.inOut(Easing.cubic),
      });
      break;
    }
  }

  if (!currentSlide) return null;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // ===== 折り目の位置計算 =====
  const tilt = TILT_MAX * Math.pow(1 - p, 2);
  const foldTop = clamp(p - tilt, 0, 1);
  const foldBot = clamp(p + tilt, 0, 1);

  // カール幅（0から緩やかに立ち上がり、終了時に縮小）
  const curlScale = interpolate(p, [0, 0.18, 0.85, 1], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const curlW = CURL_BASE_W * curlScale;

  // ===== 曲線折り目関数 =====
  // yNorm: 0=上端, 1=下端。中央がわずかに左に膨らむカーブ
  const foldX = (yNorm) => {
    const linear = foldTop + (foldBot - foldTop) * yNorm;
    const curve = FOLD_CURVE * curlScale * Math.sin(yNorm * Math.PI);
    return linear - curve;
  };

  const backLeftX = (yNorm) => foldX(yNorm) - curlW;
  const shadowLeftX = (yNorm) => foldX(yNorm) - curlW * 2.2;
  const foldShadowRightX = (yNorm) => Math.min(foldX(yNorm) + 0.06, 1);

  // ===== カーブドポリゴン生成ユーティリティ =====
  const cp = (v) => clamp(v * 100, 0, 100).toFixed(1);

  // 右側クリップ（折り目の右側。右上→右下→折り目下→曲線で折り目上へ）
  const buildOldClip = () => {
    const pts = [];
    pts.push(`${cp(foldX(0))}% 0%`);
    pts.push(`100% 0%`);
    pts.push(`100% 100%`);
    pts.push(`${cp(foldX(1))}% 100%`);
    for (let i = N_PTS - 1; i >= 1; i--) {
      const t = i / N_PTS;
      pts.push(`${cp(foldX(t))}% ${cp(t)}%`);
    }
    return `polygon(${pts.join(", ")})`;
  };

  // 2曲線間の帯状クリップ
  const buildBandClip = (rightFn, leftFn) => {
    const pts = [];
    // 右辺を上から下へ
    for (let i = 0; i <= N_PTS; i++) {
      const t = i / N_PTS;
      pts.push(`${cp(rightFn(t))}% ${cp(t)}%`);
    }
    // 左辺を下から上へ
    for (let i = N_PTS; i >= 0; i--) {
      const t = i / N_PTS;
      pts.push(`${cp(leftFn(t))}% ${cp(t)}%`);
    }
    return `polygon(${pts.join(", ")})`;
  };

  // クリップパスを生成
  const oldClip = buildOldClip();
  const backClip = buildBandClip(foldX, backLeftX);
  const shadowClip = buildBandClip(backLeftX, shadowLeftX);
  const foldShadowClip = buildBandClip(foldShadowRightX, foldX);

  // ハイライト（折り目の細い帯）
  const hlLeft = (t) => foldX(t) - 0.004;
  const hlRight = (t) => foldX(t) + 0.004;
  const highlightClip = buildBandClip(hlRight, hlLeft);

  // ===== 不透明度（開始時は緩やかにフェードイン） =====
  const shadowOp = interpolate(p, [0, 0.18, 0.85, 1], [0, 0.4, 0.35, 0]);
  const backOp = interpolate(p, [0, 0.18, 0.92, 1], [0, 1, 1, 0]);

  // ===== ページ裏面グラデーション（折り目位置に動的追従） =====
  const bl = backLeftX(0.5) * 100;
  const fr = foldX(0.5) * 100;
  const bw = Math.max(fr - bl, 1);
  const gs = (frac) => clamp(bl + bw * frac, 0, 100).toFixed(1);

  const backGradient = `linear-gradient(to right,
    rgba(160,155,148,${(backOp * 0.35).toFixed(3)}) ${gs(0)}%,
    rgba(240,236,230,${backOp.toFixed(3)}) ${gs(0.08)}%,
    rgba(255,253,250,${backOp.toFixed(3)}) ${gs(0.28)}%,
    rgba(252,249,245,${backOp.toFixed(3)}) ${gs(0.50)}%,
    rgba(242,238,232,${backOp.toFixed(3)}) ${gs(0.75)}%,
    rgba(225,221,215,${backOp.toFixed(3)}) ${gs(0.92)}%,
    rgba(0,0,0,${(backOp * 0.15).toFixed(3)}) ${gs(1)}%)`;

  // 折り目影グラデーション（折り目位置に追従）
  const foldMidPct = cp(foldX(0.5));
  const foldShadowEndPct = cp(foldX(0.5) + 0.06);

  return (
    <div
      style={{
        width: W,
        height: H,
        position: "relative",
        overflow: "hidden",
        backgroundColor: "#000",
      }}
    >
      {/* ===== Layer 1: 新スライド（底面・常に静止） ===== */}
      <Img
        src={staticFile(`slides/${currentSlide.slideFile}`)}
        style={{
          position: "absolute",
          width: W,
          height: H,
          objectFit: "contain",
          zIndex: 1,
        }}
      />

      {/* ===== Layer 2: 影（新スライド上、カーブに追従） ===== */}
      {isTransitioning && shadowOp > 0.01 && (
        <div
          style={{
            position: "absolute",
            width: "100%",
            height: "100%",
            clipPath: shadowClip,
            background: `linear-gradient(to right,
              transparent,
              rgba(0,0,0,${(shadowOp * 0.5).toFixed(3)}) 50%,
              rgba(0,0,0,${shadowOp.toFixed(3)}))`,
            zIndex: 2,
            pointerEvents: "none",
          }}
        />
      )}

      {/* ===== Layer 3: 旧スライド（折り目の右側 = 未捲れ部分） ===== */}
      {isTransitioning && prevSlide && (
        <div
          style={{
            position: "absolute",
            width: "100%",
            height: "100%",
            zIndex: 3,
            clipPath: oldClip,
          }}
        >
          <Img
            src={staticFile(`slides/${prevSlide.slideFile}`)}
            style={{
              position: "absolute",
              width: W,
              height: H,
              objectFit: "contain",
            }}
          />
        </div>
      )}

      {/* ===== Layer 3b: 折り目の影（旧スライド上、カーブに追従） ===== */}
      {isTransitioning && prevSlide && (
        <div
          style={{
            position: "absolute",
            width: "100%",
            height: "100%",
            zIndex: 3,
            clipPath: foldShadowClip,
            background: `linear-gradient(to right,
              rgba(0,0,0,0.18) ${foldMidPct}%,
              transparent ${foldShadowEndPct}%)`,
            pointerEvents: "none",
          }}
        />
      )}

      {/* ===== Layer 4: ページ裏面（カール部分：紙グラデーション＋透かし） ===== */}
      {isTransitioning && prevSlide && backOp > 0.01 && (
        <div
          style={{
            position: "absolute",
            width: "100%",
            height: "100%",
            clipPath: backClip,
            zIndex: 4,
            overflow: "hidden",
          }}
        >
          {/* 紙の裏面グラデーション（円筒状カールのシミュレーション） */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: backGradient,
            }}
          />
          {/* 旧スライドの薄い透かし（紙越しの透け感） */}
          <Img
            src={staticFile(`slides/${prevSlide.slideFile}`)}
            style={{
              position: "absolute",
              width: W,
              height: H,
              objectFit: "contain",
              opacity: 0.06,
              transform: "scaleX(-1)",
            }}
          />
        </div>
      )}

      {/* ===== Layer 5: 折り目エッジのハイライト（光反射） ===== */}
      {isTransitioning && prevSlide && backOp > 0.01 && (
        <div
          style={{
            position: "absolute",
            width: "100%",
            height: "100%",
            clipPath: highlightClip,
            background: `rgba(255,255,255,${(backOp * 0.55).toFixed(3)})`,
            zIndex: 5,
            pointerEvents: "none",
          }}
        />
      )}
    </div>
  );
};
