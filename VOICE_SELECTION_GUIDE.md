# ボイス選定ガイド：Vrew「春人」の代替

## 結論

Vrewの「春人（はると）」は **Vrew独自開発TTSのオリジナル音声** でした。
Microsoft AzureのTTSではなく、Vrew社の独自エンジンによるものです。

そのため、APIで「春人」と完全に同じ声を再現することはできません。
ただし、**似た声質のAzure TTS男性ボイス**で代替することで完全自動化が可能です。

---

## Azure日本語男性ボイス 比較

| Voice ID | 名前 | 特徴 | 研修向き度 |
|----------|------|------|-----------|
| `ja-JP-KeitaNeural` | Keita | 落ち着いた成人男性。ニュートラルで聞きやすい | ★★★★★ |
| `ja-JP-NaokiNeural` | Naoki | やや若い男性。明るめのトーン | ★★★★☆ |
| `ja-JP-DaichiNeural` | Daichi | 成熟した男性。低めの声 | ★★★★☆ |
| `ja-JP-MasaruMultilingualNeural` | Masaru | 多言語対応。落ち着いた声質 | ★★★☆☆ |

**推奨**: まず `ja-JP-KeitaNeural` を試してみてください。
「春人」のような落ち着いた研修ナレーション向きの声質に最も近いと考えられます。

---

## 試聴方法

### 方法1: Azure Speech Studio（無料・登録不要）

1. https://speech.microsoft.com/portal/voicegallery にアクセス
2. 言語で「Japanese (Japan)」を選択
3. 各ボイスを選んで「Try it out」タブで任意のテキストを入力
4. Playボタンで試聴

### 方法2: Azure AI Foundry

1. https://ai.azure.com/explore/aiservices/speech/voicegallery にアクセス
2. 日本語ボイスを試聴可能

### 方法3: サードパーティデモ

- https://json2video.com/ai-voices/azure/languages/japanese/
  各ボイスのサンプルが聴けます

---

## 試聴用テキスト例

研修動画の雰囲気を確認するために、以下のテキストで試聴することを推奨:

```
本日の研修にようこそ。
この研修では、基本的な業務フローについて学びます。
まず「報告・連絡・相談」、いわゆるホウレンソウについて説明します。
報告とは、上司に対して業務の進捗を伝えることです。
```

---

## SSMLによる微調整

Azure TTSではSSML（Speech Synthesis Markup Language）で細かい調整が可能です:

```xml
<!-- 読み上げ速度を遅めに（研修向き） -->
<prosody rate="0.95">本日の研修にようこそ。</prosody>

<!-- 間（ポーズ）を入れる -->
報告とは、<break time="300ms"/>上司に対して業務の進捗を伝えることです。

<!-- 読み仮名を指定 -->
<phoneme alphabet="ipa" ph="しんちょく">進捗</phoneme>
```

---

## コスト比較

| サービス | 無料枠 | 有料単価 |
|---------|--------|---------|
| Azure Speech (F0) | 月50万文字 | ¥2.24/1万文字 |
| Vrew (FREE) | 月1万文字 | - |
| Vrew (LIGHT) | 月10万文字 | ¥900/月 |
| Vrew (STANDARD) | 月50万文字 | ¥1,800/月 |

Azure Speech Serviceは無料枠だけで研修動画数十本分をカバーでき、
API経由で完全自動化できるため、コストパフォーマンスが優れています。

---

## 次のステップ

1. Azure Speech Studio で日本語男性ボイスを試聴
2. クライアントに候補ボイスのサンプルを聴いてもらう
3. 決まったボイスIDを `scripts/generate-audio.mjs` の `DEFAULT_VOICE` に設定
4. `npm run build:all` で完全自動化パイプライン実行
