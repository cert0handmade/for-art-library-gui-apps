# AtelierDeck (`for-art-library-gui-apps`)

**AtelierDeck** は、[Certified Handmade (`https://certified-handmade.com/`)](https://certified-handmade.com/) と連動して動作する、スタンドアローン・ローカル動作の **Steam風アート・イラスト専用ライブラリGUIアプリ** です。

Steamのライブラリ体験（左側の棚リスト＋カバーアートグリッド＋ヒーローバナー詳細画面＋フルスクリーン展示モード）から着想を得つつ、独自のデザイン・ブランディング（深海スレート＆シアン基調の **AtelierDeck**）として構築しています。

---

## 主な機能 (Features)

1. **ローカル・アートライブラリ管理 (Steam-inspired Launcher Shell)**
   - **監視フォルダ & 自動サムネイルキャッシュ**: イラストフォルダを登録して自動スキャン・ファイル変更監視（`fs.watch`）
   - **コレクション & タグ & お気に入り & 5段階評価**: 作品を自由な棚（コレクション）やタグで整理
   - **作品詳細ヒーロービュー**: 作品の背景ブラー演出付きヒーローバナー、解像度/サイズ/メタデータ表示、お絵描きソフト等での外部起動、制作メモ記録
   - **Big Gallery Mode**: キーボード操作 (`←`/`→`/`Space`/`I`/`Esc`) と拡大表示に対応したフルスクリーン展示ビューア

2. **Certified Handmade (`CHM-Protocol v1`) 完全双方向連動**
   - **オフラインEd25519電子署名 & QR焼き込み (`CHM証明スタジオ`)**:
     - 正規化非乗算RGBA8ピクセルのSHA-256、作品領域 `[x, y, w, h]`、ライセンス（ARR / CC0 / CC BY 系）、AI学習意思表示シグナルを RFC 8949 決定的CBORとして署名
     - 余白バーに `https://certified-handmade.com/verify#proof=...` のQRコードと `tEXt` メタデータ（`CHM-Protocol: 1`, `CHM-Artwork-ID`）を無劣化PNG出力
     - 元画像と同じフォルダへ `.certified.png` として保存し、即座にライブラリへ反映
   - **4次元検証インスペクタ & 一括スキャン**:
     - A. Ed25519 署名検証 / B. 作品領域ピクセル整合性 / C. ローカル公開鍵トラスト / D. ライセンス & AI学習ポリシー表示
     - `#proof=` URL コピーや `certified-handmade.com/verify` Web検証ページへのワンクリック連携
   - **鍵保管庫 (`Key Vault`)**:
     - Ed25519鍵ペアの生成・PBKDF2-SHA256 + AES-256-GCM 暗号化バックアップ (`.chkey.json`) のエクスポート／インポート（Web版 `certified-handmade.com` と完全互換）
     - `certified-handmade-public-key` JSON バンドル入出力とローカル信頼済み公開鍵リスト管理

---

## 開発・起動方法 (Quick Start)

```bash
# 1. 依存パッケージのインストール
# (npm 11+ / allowScripts環境でElectronバイナリ展開が必要な場合は --ignore-scripts=false を付与)
npm install --ignore-scripts=false

# 2. ビルド & スタンドアローン起動
npm start

# 開発モード (Vite HMR + Electron)
npm run dev

# CHM-Protocol v1 互換テスト実行
npm test
```

---

## 技術スタック (Tech Stack)

- **Desktop Runtime**: Electron 34 (`contextIsolation: true`, `atelier-file://` ローカルセキュアプロトコル)
- **UI**: React 19 + TypeScript + Tailwind CSS v4 + Lucide Icons
- **Certified Handmade Protocol v1**: `@noble/ed25519`, `@noble/hashes`, `cborg` (RFC 8949 Canonical CBOR), `fast-png`, `qrcode`, `jsqr`

## License

MIT License — see [LICENSE](./LICENSE).
