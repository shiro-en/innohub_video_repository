#!/bin/bash
# =============================================================
# archive-video.sh
# 完成した動画の作業ファイルを archive/ フォルダに保存するスクリプト
# 使い方: bash scripts/archive-video.sh "動画名"
#   例: bash scripts/archive-video.sh "3-1-6_役割設定（ロールプロンプト）の威力"
# =============================================================

set -e

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

# 引数チェック
if [ -z "$1" ]; then
  echo "❌ エラー: 動画名を引数に指定してください"
  echo "   例: bash scripts/archive-video.sh \"3-1-6_役割設定（ロールプロンプト）の威力\""
  exit 1
fi

VIDEO_NAME="$1"
ARCHIVE_DIR="${ROOT_DIR}/archive/${VIDEO_NAME}"

echo "📦 アーカイブ開始: ${VIDEO_NAME}"
echo "   保存先: ${ARCHIVE_DIR}"

# ディレクトリ作成
mkdir -p "${ARCHIVE_DIR}/slides"

# input/ 以下のファイルをコピー
FILES=(script.txt script.docx mapping.json narration.mp3 narration.srt)
for f in "${FILES[@]}"; do
  SRC="${ROOT_DIR}/input/${f}"
  if [ -f "$SRC" ]; then
    cp "$SRC" "${ARCHIVE_DIR}/"
    echo "   ✅ ${f}"
  else
    echo "   ⚠️  ${f} が見つかりません（スキップ）"
  fi
done

# public/slides/ の PNG をコピー
SLIDE_COUNT=0
for png in "${ROOT_DIR}/public/slides/"*.png; do
  if [ -f "$png" ]; then
    cp "$png" "${ARCHIVE_DIR}/slides/"
    SLIDE_COUNT=$((SLIDE_COUNT + 1))
  fi
done
echo "   ✅ slides/ (${SLIDE_COUNT}枚)"

# 完成 MP4 をコピー
MP4_SRC="${ROOT_DIR}/out/${VIDEO_NAME}.mp4"
if [ -f "$MP4_SRC" ]; then
  cp "$MP4_SRC" "${ARCHIVE_DIR}/"
  echo "   ✅ ${VIDEO_NAME}.mp4"
else
  echo "   ⚠️  ${VIDEO_NAME}.mp4 が out/ に見つかりません（スキップ）"
fi

echo ""
echo "✅ アーカイブ完了！"
echo "   ${ARCHIVE_DIR}"
echo ""
echo "📂 保存ファイル一覧:"
ls -lh "${ARCHIVE_DIR}"
