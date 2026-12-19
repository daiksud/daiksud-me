# 開発規約

## 変更を提出する

1. 既存の Issue と PR を確認し、最新の `main` から作業ブランチを作ります。
2. [開発環境を準備](README.md#手元でサイトを開く)し、[変更に応じたテスト](docs/development/testing.md)を実行します。
3. [PR テンプレート](.github/pull_request_template.md)に沿って Draft PR を作ります。目的、変更後の動作、検証方法と結果を書き、補助コメントを削除します。
4. レビューを依頼する時点で Ready にします。[CI とレビュー](docs/development/ci.md)は並行して進められます。
5. 必須チェック、Preview、承認、未解決のスレッドを確認し、保護ルールを満たしたら squash merge します。PR のタイトルと本文がコミットに残るため、単独で読んでも内容が分かる形に整えます。

`main` への反映後は [CI](.github/workflows/ci-push.yml) と [Cloudflare のデプロイ](docs/development/deployment.md)を確認します。GitHub Releases の公開手順はありません。

## コミットと PR のタイトル

Conventional Commits に従い、必要に応じてスコープを付けます。破壊的変更は `!` または `BREAKING CHANGE:` で示します。

- `fix: 記事リンクを修正する`
- `feat: タグによる絞り込みを追加する`
- `docs: 開発手順を更新する`

[PRLint](.github/workflows/prlint.yml) は PR のタイトルと本文を一つのコミットメッセージとして検証します。Dependabot の PR は対象外です。
直近のコミットを手元で確認するには、次のコマンドを使います。

```sh
git log -1 --format=%B | mise exec -- pnpm run commitlint
```

## GitHub Actions を変更する

ワークフローと同一リポジトリの Action（`$/...`）の依存関係は [actions.lock](.github/workflows/actions.lock) に固定します。
複合 Action 内の SHA 固定を保ち、CodeQL の未固定タグ警告を避けるため、依存関係を変更したら次の順で実行します。

```sh
gh actions-lock --no-narrow
gh actions-lock --verify
```

ワークフローのファイル名を変更するときは、[起動権限](docs/development/ci.md#ワークフローの起動権限)も確認してください。

## ラベルの自動付与

[Issue Forms](.github/ISSUE_TEMPLATE) は不具合に `bug`、機能・改善提案に `enhancement` を付けます。コミットの種別はタイトルで示します。

[Labeler](.github/workflows/labeler.yml) は、変更ファイルがすべて開発文書なら `documentation` を付け、条件から外れたら削除します。
公開記事（`src/content/posts/`）は対象外です。ほかのラベルを維持するため、[ラベルを個別に操作する修正](https://github.com/actions/labeler/commit/b7a88044754812b108a54feec878dd5c328bba59)の SHA に固定しています。

判定にはマージ先コミットの[ルール](.github/labeler.yml)を使い、PR のコードはチェックアウトしません。
フォークからの PR、Dependabot が作成した PR、Dependabot が起動した実行ではラベルを書き込みません。

## ラベル設定の適用

[settings.yml](.github/settings.yml) は標準 10 ラベルをリポジトリ内の ID で管理します。
`blog` や Dependabot などの未宣言ラベルと既存の割り当ては維持します。
[settings-pr](.github/workflows/settings-pr.yml) は gh-settings v0.29.0 で `daiksud/gh-settings@v0` 形式の設定を検証します。GitHub の実設定の読み取り、差分確認、適用は行いません。

管理者が同じバージョンの gh-settings と既存の GitHub CLI 認証を使って手動で適用します。
まず `origin` が `https://github.com/daiksud/daiksud-me.git` であることを確認し、設定を検証して差分を表示します。

```sh
git remote get-url origin
gh settings validate
gh settings plan
```

既存の権限とラベル ID を確認し、宣言したラベルだけに意図した差分がある場合に限り、適用して再確認します。
全設定のエクスポート結果をそのまま適用したり、削除や権限・セキュリティ・保護設定の変更を含めたりしないでください。

```sh
gh settings apply
gh settings plan
```

新規ラベルの ID は `apply` がファイルに書き戻すので、差分をレビューしてコミットします。
`plan` と `apply` は別の操作です。失敗時は一部だけ反映されている可能性があるため、実ラベルを再取得し、ID、属性、管理外のラベルと割り当てを確認します。
