#!/bin/bash
# ============================================================
# build-video.sh - 研修動画ワンコマンド生成パイプライン
# ============================================================
#
# 使い方:
#   ./scripts/build-video.sh                          # Azure TTS（デフォルト）
#   ./scripts/build-video.sh --tts elevenlabs         # ElevenLabs TTS
#   ./scripts/build-video.sh --voice keita --rate 0.90 --pitch +5%  # Azure オプション指定
#
# 前提 (Azure):
#   - 環境変数 AZURE_SPEECH_KEY, AZURE_SPEECH_REGION が設定済み
#
# 前提 (ElevenLabs):
#   - 環境変数 ELEVENLABS_API_KEY が設定済み
#   - 環境変数 ELEVENLABS_VOICE_ID が設定済み（省略可）
#
# ============================================================

set -e

echo "============================================"
echo "  🎬 研修動画自動生成パイプライン"
echo "============================================"
echo ""

# フラグを解析
USE_ELEVENLABS=false
PREVIEW_ARGS=""
EXTRA_ARGS=()
NEXT_IS_PREVIEW_TIME=false
STUDIO_MODE=false
for arg in "$@"; do
  if [ "$NEXT_IS_PREVIEW_TIME" = true ]; then
    PREVIEW_ARGS="--max-duration $arg"
    echo "   ⚠️  プレビューモード: 最初の${arg}秒のみ生成"
    NEXT_IS_PREVIEW_TIME=false
  elif [ "$arg" = "elevenlabs" ] && [ "$PREV_ARG" = "--tts" ]; then
    USE_ELEVENLABS=true
  elif [ "$arg" = "--preview" ]; then
    PREVIEW_ARGS="--max-duration 60"
    echo "   ⚠️  プレビューモード: 最初の60秒のみ生成"
  elif [ "$arg" = "--preview-time" ]; then
    NEXT_IS_PREVIEW_TIME=true
  elif [ "$arg" = "--studio" ]; then
    STUDIO_MODE=true
    echo "   🎬 スタジオモード: レンダリングせず Remotion Studio を起動"
  elif [ "$arg" != "--tts" ]; then
    EXTRA_ARGS+=("$arg")
  fi
  PREV_ARG="$arg"
done

# Step 1: 入力ファイルチェック
echo "📋 Step 1: 入力ファイルチェック"
if [ ! -f "./input/script.txt" ]; then
  echo "❌ input/script.txt が見つかりません"
  exit 1
fi
echo "   ✅ script.txt"

if [ -d "./input/slides" ]; then
  SLIDE_COUNT=$(ls -1 ./input/slides/*.{jpg,jpeg,png} 2>/dev/null | wc -l)
  echo "   ✅ slides/ (${SLIDE_COUNT}枚)"
else
  echo "   ⚠️  slides/ フォルダなし（スライドなしで続行）"
fi

if [ -f "./input/bgm.mp3" ]; then
  echo "   ✅ bgm.mp3"
else
  echo "   ⚠️  bgm.mp3 なし（BGMなしで続行）"
fi
echo ""

# Step 2: 音声生成（Azure TTS または ElevenLabs）
if [ "$USE_ELEVENLABS" = true ]; then
  echo "🎙️  Step 2: ElevenLabs TTS 音声生成"
  node scripts/generate-audio-elevenlabs.mjs --input ./input/script.txt --output ./input
else
  echo "🎙️  Step 2: Azure TTS 音声生成"
  node scripts/generate-audio.mjs --input ./input/script.txt --output ./input "${EXTRA_ARGS[@]}"
fi
echo ""

# Step 3: Remotionコンポジション生成
echo "🎞️  Step 3: Remotion コンポジション生成"
node scripts/generate-composition.mjs --input ./input --output ./src/generated-data.js $PREVIEW_ARGS
echo ""

# Step 4: 動画レンダリング or Remotion Studio 起動
if [ "$STUDIO_MODE" = true ]; then
  echo "🎬 Step 4: Remotion Studio 起動"
  echo "   ブラウザで http://localhost:3000 が開きます"
  echo "   終了するには Ctrl+C を押してください"
  echo ""
  npx remotion studio
else
  echo "🎥 Step 4: 動画レンダリング"
  mkdir -p out
  npx remotion render TrainingVideo out/video.mp4 --codec h264
  echo ""
  echo "============================================"
  echo "  ✅ 完成: out/video.mp4"
  echo "============================================"
  echo ""
  echo "プレビュー: npx remotion studio"
fi
