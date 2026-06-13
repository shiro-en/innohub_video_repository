# Remotion 研修動画自動生成ツール

企業研修動画の制作を **完全自動化** するRemotionプロジェクトです。
ナレーション台本（テキスト）と画面資料（JPEG）を入れてコマンド1つでMP4動画を生成します。

**Vrew・Premiere Pro 不要。** 音声合成にはAzure Speech Service（Neural TTS）を使用。

## 🎬 自動化される工程

| 従来の手作業 | 本ツールでの自動化 |
|------------|----------------|
| ① 台本・資料受取 | → `input/` に配置するだけ |
| ② Vrewで音声生成 + SRT作成 | → **Azure TTS で自動生成** |
| ③ Premiere Proでテロップ作成 | → **SRTから自動配置** |
| ④ 画像配置 + ページ捲り | → **Remotionで自動トランジション** |
| ⑤ BGM追加 + 書き出し | → **自動ミックス + MP4出力** |

## 🚀 クイックスタート

```bash
# 1. セットアップ
npm install

# 2. Azure APIキー設定
export AZURE_SPEECH_KEY=your_key_here
export AZURE_SPEECH_REGION=japaneast

# 3. input/ にファイル配置（後述）

# 4. ワンコマンドで動画生成！
npm run build:all
# → out/video.mp4 が完成
```

## 📁 プロジェクト構成

```
remotion-training-video/
├── input/                          # ← ここにファイルを配置
│   ├── script.txt                  # ナレーション台本
│   ├── slides/                     # 画面資料（JPEG/PNG）
│   │   ├── 01.jpg
│   │   └── ...
│   ├── bgm.mp3                     # BGMファイル（任意）
│   └── mapping.json                # (自動生成) スライド↔テロップ対応
├── scripts/
│   ├── generate-audio.mjs          # Azure TTS 音声生成
│   ├── generate-composition.mjs    # Remotion タイムライン生成
│   └── build-video.sh              # ワンコマンドパイプライン
├── src/
│   ├── TrainingVideo.jsx           # メインコンポジション
│   ├── components/
│   │   ├── Subtitle.jsx            # テロップ（1行/2行対応）
│   │   ├── SlideDisplay.jsx        # スライド + トランジション
│   │   └── PageTurnTransition.jsx  # ページ捲りエフェクト
│   └── utils/
│       ├── parse-srt.js            # SRTパーサー
│       └── slide-mapping.js        # スライドマッピング
└── out/                            # 完成動画の出力先
```

## 📝 台本フォーマット（script.txt）

```text
# コメント行（無視される）

# --- スライド1 ---
本日の研修にようこそ
この研修では、基本的な業務フローについて学びます

# --- スライド2 ---（空行でスライド切り替え）
「報告・連絡・相談」
いわゆるホウレンソウについて説明します
まず報告とは、上司に対して業務の{進捗|しんちょく}を伝えることです
```

**ルール:**
- **1行 = 1テロップ**（画面下部に1行表示）
- **鉤括弧の連続行 = 2行テロップ**（自動で2行にまとめる）
- **空行 = スライド切り替え**ポイント
- **`#`** = コメント（無視）
- **`{漢字|よみがな}`** = 読み仮名指定（Azure TTSに反映）
- **`[pause:500ms]`** = ポーズ挿入

## 🎙️ 音声ボイスの選択

Azure日本語男性ボイス（「春人」の代替）:

| オプション | Voice ID | 特徴 |
|-----------|----------|------|
| `keita`（デフォルト） | ja-JP-KeitaNeural | 落ち着いた成人男性。研修向き |
| `naoki` | ja-JP-NaokiNeural | やや若い男性 |
| `daichi` | ja-JP-DaichiNeural | 成熟した男性 |
| `masaru` | ja-JP-MasaruMultilingualNeural | 多言語対応 |

```bash
# ボイス指定
npm run build:all -- --voice naoki

# 速度調整（デフォルト: 0.95 = やや遅め）
npm run build:all -- --rate 0.90
```

## 💰 Azure Speech Service のコスト

**無料枠: 月50万文字**（F0プラン）で、研修動画なら数十本分に相当します。
有料の場合も1万文字あたり約2円と非常に安価です。

セットアップ: https://azure.microsoft.com/ja-jp/products/ai-services/speech-services/

## 🤖 Claude Code での完全自動化

```bash
claude -p "
input/script.txt と input/slides/ の内容を確認して、
1. 台本を解析してスライドとテロップの対応を確認
2. 必要なら mapping.json を調整
3. build-video.sh を実行して動画を生成してください
" --allowedTools bash,read,write
```
