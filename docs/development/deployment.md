---
type: Guide
title: Cloudflare へのデプロイ
description: Workers Builds の設定と GitHub への記録を確認し、Preview が見つからない場合に原因を切り分ける。
---

## Cloudflare へのデプロイ

[daiksud/daiksud-me](https://github.com/daiksud/daiksud-me) のビルドと配信は Cloudflare Workers Builds が行います。
GitHub Actions は成功したデプロイを記録し、PR の検証に使います。

| 設定 | 値と参照先 |
| --- | --- |
| Worker と配信ディレクトリ | [wrangler.jsonc](../../wrangler.jsonc) の `daiksud-me` と `./dist` |
| 本番オリジン | [astro.config.ts](../../astro.config.ts) の `site`。DNS と Cloudflare のカスタムドメインは別途管理 |
| ビルドのチェック名 | `Workers Builds: daiksud-me` |
| `main` のデプロイ | `production` に [https://daiksud.me/](https://daiksud.me/) を記録 |
| ほかのブランチのデプロイ | `preview` に `https://<alias>-daiksud-me.daiksud-a1f.workers.dev/` を記録 |

Worker 名、チェック名、Preview のドメインは GitHub の所有者名やリポジトリ名とは独立した設定です。

### 検索エンジン向けの設定

[配信ヘッダー](../../public/_headers)で全ホストに `X-Robots-Tag: noindex` を設定し、
本番の `https://daiksud.me/*` だけでこのヘッダーを削除します。
通常の `workers.dev` URL と Preview は検索結果から除外します。

本番反映後は `pnpm run test:acceptance https://daiksud.me/` でページ、共有画像、RSS、404 の応答を確認します。
ローカルのテストサーバーは配信ヘッダーを再現しません。

### Workers Builds の設定

Worker の **Settings → Build** で現在の値を確認します。リポジトリの変更だけではこの設定は更新されません。

1. ビルドコマンドに `pnpm run build` を指定します。
2. 本番と Preview それぞれのデプロイコマンドを確認します。Wrangler を `pnpm exec wrangler` で起動し、環境ごとのサブコマンドとオプションを維持します。
3. `NODE_VERSION`、`PNPM_VERSION` に古いバージョン指定が残っていないか、`SKIP_DEPENDENCY_INSTALL` で依存関係のインストールを省略していないか確認します。
4. ビルドログで、Node.js と pnpm のバージョン、インストール、ビルド、デプロイの各コマンドを確認します。

[開発環境と同じ指定](testing.md#ツールと依存関係を更新する)を使います。
Node.js は `.node-version`、パッケージマネージャーは `pnpm-lock.yaml`、pnpm のバージョンは `package.json` の `packageManager` で決まります。
既定の Corepack 設定では `packageManager` が `PNPM_VERSION` より優先されます。
Cloudflare の[ビルド設定](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)と[ビルドイメージ](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/)も参照してください。

### Zenn の記事を反映する

[daiksud/zenn の Blog](https://github.com/daiksud/zenn/actions/workflows/blog.yml) は `main` の記事変更を検証し、
[Deploy Hook](https://developers.cloudflare.com/workers/ci-cd/builds/deploy-hooks/) で `daiksud-me` の `main` を再ビルドします。
Hook の名前は `daiksud-zenn-articles` です。URL は Zenn 側の Actions Secret `DAIKSUD_ME_DEPLOY_HOOK` に保存します。

1. Blog の実行結果で検証とビルドの受付を確認します。受付時点では公開は完了していません。
2. ジョブに表示されたビルド ID を Workers Builds の履歴と照合し、デプロイ成功後に記事一覧と RSS を確認します。
3. 原稿を取得できない場合や公開日時が不正な場合はビルドが失敗し、公開中のサイトが残ります。原因を解消して再実行します。

予約時刻を過ぎてから手動で反映する場合も、Blog の「Run workflow」で `main` を指定します。時刻に合わせた定期実行はありません。

### GitHub にデプロイを記録する仕組み

[Record Cloudflare deployment](../../.github/workflows/record-cloudflare-deployment.yml) は、対象リポジトリの Cloudflare アプリから成功したビルドの通知を受け取ると、Check Suite を取得します。
Check と Suite の SHA が一致し、ブランチ名が空でなければ、その SHA に GitHub Deployment を作成します。
続いて、環境の URL とビルドログの URL を含む `success` ステータスを記録します。

記録処理はデフォルトブランチのワークフロー実行元から [.node-version](../../.node-version) と [preview-url.mjs](../../scripts/ci/preview-url.mjs) だけを取得します。
PR のコードのチェックアウトや依存関係のインストールは行いません。

### Preview の照合

PR の [commit-stage](../../.github/actions/commit-stage/action.yml) では [preview.mjs](../../scripts/ci/preview.mjs) が PR の HEAD とブランチに対応する Check、Check Suite、Deployment を探します。
Cloudflare アプリ、リポジトリ、SHA、ブランチ、環境が一致し、最新の Deployment ステータスが成功で、ログと Preview の URL も一致した場合に、その Preview を検証します。

記録と照合では同じ URL 生成処理を使います。[Workers SDK の規則](https://github.com/cloudflare/workers-sdk/blob/08d694cc8ed69ffe264405a342f1ae0f233d7792/packages/deploy-helpers/src/deploy/helpers/preview-alias.ts)に合わせてブランチ名の記号と大文字・小文字を正規化し、長い場合は元の名前から計算したハッシュを末尾に付けて短縮します。
英字で始まる有効なエイリアスを生成できない場合は失敗します。

### Preview が見つからないとき

| 状況 | 調べる場所 |
| --- | --- |
| Cloudflare のチェックが失敗した | Workers Builds のログで依存関係のインストール、ビルド、デプロイのどこで失敗したかを確認します。 |
| チェックが成功しても Deployment がない | GitHub Actions の `Record Cloudflare deployment` で Check Suite の取得結果、SHA、ブランチ名、Deployment の作成結果を確認します。 |
| Deployment はあるが成功の記録がない | URL の生成とステータスの登録を確認します。途中で失敗した記録や再実行による重複は自動修復されません。 |
| 成功の記録があっても `commit-stage` が進まない | 現在の PR の HEAD とブランチに対応する記録か、ログと環境の URL が一致するかを確認します。 |
| Preview を照合した後に失敗した | [HTTP 応答](../features/preview-smoke.feature.md)と[受入テストの診断情報](testing.md#失敗箇所を調べる)を確認します。 |

`main` へのマージには `preview` のデプロイ成功が必要です。
この要件だけを取り消す場合は、GitHub の **Settings → Rules → Rulesets → default → Required deployments** から `preview` だけを削除し、ほかのルールを維持します。
