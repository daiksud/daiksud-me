---
type: Guide
title: 開発環境とテスト
description: 検証する内容に応じてコマンドを選び、失敗時のログやブラウザーの記録を確認する。
---

## 開発環境とテスト

[README の手順](../../README.md#手元でサイトを開く)で依存関係をインストールし、リポジトリのルートで実行します。
開発サーバーを起動せずにテストできます。

### 変更内容に合わせて選ぶ

コマンドは [package.json](../../package.json) の `scripts` で定義しています。

| 確認したいこと | コマンド | 追加の前提 |
| --- | --- | --- |
| Astro コンポーネントを含む型チェック | `mise exec -- pnpm run check` | なし |
| 静的サイトの生成 | `mise exec -- pnpm run build` | なし |
| 日付、タイトル、記事順、タグ、共有画像の単体テスト | `mise exec -- pnpm run test:unit` | なし |
| Preview の照合と Codex 自動承認の判定 | `mise exec -- pnpm run test:ci` | Python 3（`python3`） |
| テスト用の記事を使ったビルドとブラウザー検証 | `mise exec -- pnpm run test:integration` | Chromium |
| 単体テストと結合テスト | `mise exec -- pnpm run test` | Chromium |
| サイトのビルド、結合テスト、実際の記事を使った読者操作 | `mise exec -- pnpm run test:acceptance` | Chromium |

`main` の CI と同じ範囲を手元で確認する場合は、`check`、`test:unit`、`test:ci`、`test:acceptance` を実行します。
最後のコマンドがビルドと結合テストを含むため、別途 `build` や `test` を実行する必要はありません。
PR ではさらに [Preview の照合と検証](ci.md)を行います。

### ブラウザーを準備する

初回と Playwright の更新後は、リポジトリで使うバージョンに合う Chromium をインストールします。

```sh
mise exec -- pnpm exec playwright install --only-shell chromium
```

Linux でシステムの依存関係も必要な場合は、上のコマンドの `install` の後に `--with-deps` を追加します。

### Preview も確認する

PR の対象コミットとブランチに対応する [Deployment](deployment.md) の URL を `PREVIEW_URL` に設定してから、目的に合うコマンドを選びます。
手元のコマンドは渡された URL をそのまま使います。CI での照合は [preview.mjs](../../scripts/ci/preview.mjs) が行います。

- `mise exec -- pnpm run test:smoke "$PREVIEW_URL"` で [Preview のルートの HTTP 応答](../features/preview-smoke.feature.md) を確認します。
- `mise exec -- pnpm run test:acceptance "$PREVIEW_URL"` でローカルの検証に続けて Preview でも読者操作を確認します。

### 失敗箇所を調べる

[受入テスト](../../scripts/ci/acceptance.mjs)は最初の失敗で停止し、自動再試行しません。
`test-results/acceptance/` の `command-1.log` は結合テスト、`command-2.log` はローカル、`command-3.log` は Preview の実行ログです。
Preview を指定しない場合、3 番目のコマンドは実行しません。

ブラウザーでの失敗は次のディレクトリのスクリーンショットやトレースを確認します。
CI では [acceptance-stage](../../.github/actions/acceptance-stage/action.yml) が診断情報をアーティファクトに保存します。

| ディレクトリ | 対象 |
| --- | --- |
| `fixtures-populated/`、`fixtures-empty/` | テスト用の記事がある場合と空の場合 |
| `local/`、`preview/` | ローカルビルドと Preview の読者操作 |

### テストを追加する

- [単体テスト](../../src/lib)は公開関数の入力と結果を検証します。
- [結合テスト](../../tests/content.build.test.mjs)は[専用のフィクスチャ](../../tests/fixtures)で一時プロジェクトを作ります。正常時の表示やメタデータに加え、タグの重複定義、古い記事の未定義タグ、予約済み URL との競合によるビルドエラーも確認します。
- [読者の操作](../../tests/acceptance/reader.browser.mjs)は[機能別の受入条件](../features)に沿って検証します。画面幅は 1920、1440、1280、1279、1000、999、390px です。[レイアウトの計測](../../tests/home-layout.browser.mjs)も同じ操作の中で行います。フォーカスや選択状態は、操作前後の表示を比較します。

ソースの文面、YAML の構造、生の HTML や CSS、クラス名、自動生成 ID、内部の呼び出し順序をテストで固定しません。
実行処理やブラウザーのアサーション、スモークテスト自体の自己テストは設けません。[受入テストの実行条件](../features/acceptance.feature.md)も参照してください。

### ツールと依存関係を更新する

| 更新対象 | バージョンの指定元 |
| --- | --- |
| Node.js | [.node-version](../../.node-version) |
| pnpm | [package.json](../../package.json) の `packageManager` |
| プロジェクトの依存関係 | `package.json` と [pnpm-lock.yaml](../../pnpm-lock.yaml) |

[mise.toml](../../mise.toml) の `idiomatic_version_file_enable_tools` で Node.js と pnpm の指定を読み込みます。
`tools.node`、`tools.pnpm`、`engines.node`、Actions の pnpm の `version` には重複して指定しません。
[mise のバージョンファイルの説明](https://mise.jdx.dev/lang/node.html#version-files)も参照してください。

GitHub Actions は `pnpm/action-setup` の後に `actions/setup-node` を実行し、`node-version-file: .node-version` と `cache: pnpm` を指定します。
キャッシュは `setup-node` に集約し、Corepack や独自のバージョン抽出スクリプトを追加しません。

[pnpm-workspace.yaml](../../pnpm-workspace.yaml) の `saveExact` で追加する依存関係のバージョンを固定します。
`allowBuilds` は指定した esbuild と workerd のインストールスクリプトを許可し、fsevents の実行を無効にします。
