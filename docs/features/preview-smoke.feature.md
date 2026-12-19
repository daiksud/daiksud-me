---
type: Feature
title: PreviewのHTTP応答
description: 対象のPreviewデプロイを照合した後に行う、ルートへの最小限のHTTPチェック。
---

## Feature: メンテナーが照合済みのPreviewの応答を確認する

### Scenario: SMOKE-01 PreviewのルートにHTTP 200を要求する

- Given: 記録されたPreviewが、現在のPRのソースHEADとブランチに対応している
- When: commit-stageがリクエストのタイムアウトを設定して `/` を要求する
- Then: 応答ステータスが正確に200である
- And: 別のステータスやリクエストエラーの場合はスモークテストが失敗する
- And: リダイレクトには追従せず、ルートへの正常な応答として数えない

### 検証範囲

[Preview の照合](../development/deployment.md#preview-の照合)で対象のコミット、ブランチ、プロバイダー、デプロイを確認します。
その後、[スモークテスト](../../scripts/ci/smoke.mjs)が `/` の応答ステータスだけを検証します。
スモークテスト自体の自己テストは設けません。ページの内容やほかのルートは[ブラウザー受入テスト](acceptance.feature.md)で確認します。
