---
type: Feature
title: PR検証のライフサイクル
description: PRの状態を維持しながら、ソースとPreviewの検証結果を必須チェックに反映する。
---

## Feature: メンテナーがマージ前にチームのPRを検証する

### Scenario: STATE-01 作業中のPRをDraftのまま検証する

- Given: DraftのPRを作成、更新、再オープン、または編集する
- When: PRの検証が成功する
- Then: PRはDraftのままで、必須チェック `pass` が成功する

### Scenario: STATE-02 レビュー中のPRで受入テストを実行する

- Given: ReadyのPRに新しいコミットをpushする
- When: commit-stageがそのコミットとブランチに対応するCloudflare Previewを確認して成功する
- Then: acceptance-stageが照合済みのPreview URLを受け取り、ローカルとPreviewで受入テストを実行する
- And: 検証中もPRはReadyのままで、レビューを続けられる

### Scenario: STATE-03 検証が失敗してもPRの状態を維持する

- Given: DraftまたはReadyのPRで検証を実行している
- When: ソースの検証または受入テストが失敗する
- Then: PRの状態は変わらず、必須チェック `pass` が失敗する

### Scenario: STATE-04 同じPRの新しい変更を検証する

- Given: PRの検証が進行中である
- When: 同じPRで新しい検証が始まる
- Then: 以前の実行をキャンセルし、PRの状態を変えずに新しい検証を進める

### Scenario: GATE-01 両ステージの成功を必須とする

- Given: commit-stageまたはacceptance-stageが失敗、キャンセル、またはスキップされた
- When: GitHubがそのリビジョンのマージ条件を評価する
- Then: 必須チェック `pass` は成功を報告しない

### Scenario: GATE-02 mainへのpush時の検証を維持する

- Given: mainにコミットがpushされる
- When: 独立したpushワークフローが実行される
- Then: ビルド、高速なチェック、フィクスチャによる結合テスト、ローカルのブラウザー受入テストを実行する
- And: 最終チェックの名前は `pass` である
- And: PRの状態操作やCloudflareへのデプロイは行わない

[PRワークフロー](../../.github/workflows/ci-pr.yml)は書き込み権限を使いません。候補コードを検証するジョブは認証情報を保持せずにチェックアウトし、commit-stageだけがChecksとDeploymentsを読み取ります。

ジョブの動作はGitHub上のPR検証と[mainへのpush時の検証](../../.github/workflows/ci-push.yml)で確認します。Previewの選択動作は [preview.test.mjs](../../tests/ci/preview.test.mjs) で検証します。
