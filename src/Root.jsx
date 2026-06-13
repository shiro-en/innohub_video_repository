import React from "react";
import { Composition } from "remotion";
import { TrainingVideo } from "./TrainingVideo";
import {
  FPS,
  TOTAL_DURATION_FRAMES,
  subtitleData as subtitleFrameData,
  slideTimeline,
} from "./generated-data.js";

// ============================================================
// generate-composition.mjs で自動生成された generated-data.js を使用
// ============================================================

const totalDuration = TOTAL_DURATION_FRAMES;

// ============================================================

export const RemotionRoot = () => {
  return (
    <>
      <Composition
        id="TrainingVideo"
        component={TrainingVideo}
        durationInFrames={totalDuration}
        fps={FPS}
        width={1920}
        height={1080}
        defaultProps={{
          subtitleData: subtitleFrameData,
          slideTimeline: slideTimeline,
          narrationFile: "narration.mp3",
          bgmFile: "bgm.mp3",
          bgmVolume: 0.07,
          transitionDuration: 20,
        }}
      />
    </>
  );
};
