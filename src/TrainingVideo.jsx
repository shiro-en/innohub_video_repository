import React from "react";
import { Audio, Sequence, useVideoConfig, staticFile } from "remotion";
import { SlideDisplay } from "./components/SlideDisplay";
import { Subtitle } from "./components/Subtitle";

/**
 * メインコンポジション: 研修動画
 *
 * Props:
 * - subtitleData: フレームベースのテロップデータ配列
 * - slideTimeline: スライド表示タイムライン配列
 * - narrationFile: ナレーション音声ファイル名
 * - bgmFile: BGMファイル名
 * - bgmVolume: BGM音量（0〜1、デフォルト0.15）
 * - transitionDuration: ページ捲りトランジションのフレーム数
 */
export const TrainingVideo = ({
  subtitleData,
  slideTimeline,
  narrationFile = "narration.mp3",
  bgmFile = "bgm.mp3",
  bgmVolume = 0.15,
  transitionDuration = 20,
}) => {
  const { durationInFrames, fps } = useVideoConfig();

  return (
    <div
      style={{
        width: 1920,
        height: 1080,
        backgroundColor: "#000",
        position: "relative",
        overflow: "hidden",
      }}
    >
      {/* レイヤー1: スライド（画面資料） */}
      <SlideDisplay
        slideTimeline={slideTimeline}
        transitionDuration={transitionDuration}
      />

      {/* レイヤー2: テロップ（字幕） */}
      <Subtitle subtitles={subtitleData} />

      {/* レイヤー3: ナレーション音声 */}
      <Audio src={staticFile(`audio/${narrationFile}`)} volume={1} />

      {/* レイヤー4: BGM（ナレーションより小さい音量・最後3秒でフェードアウト） */}
      <Audio
        src={staticFile(`audio/${bgmFile}`)}
        volume={(f) => {
          const fadeStart = durationInFrames - fps * 3;
          if (f >= fadeStart) {
            return bgmVolume * Math.max(0, (durationInFrames - f) / (fps * 3));
          }
          return bgmVolume;
        }}
        loop
      />
    </div>
  );
};
