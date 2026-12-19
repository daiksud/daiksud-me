---
type: Reference
title: CI とレビュー
description: PR と main の検証範囲、Codex のレビュー結果を使う自動承認、マージ条件を確認する。
---

## CI とレビュー

### 必須チェックを確認する

[PR の CI](../../.github/workflows/ci-pr.yml) は作成、コミットの追加、再オープン、タイトルや本文の編集で起動します。
Draft と Ready に同じ検証を適用し、PR の状態は変更しません。同じ PR で新しい実行が始まると古い実行をキャンセルします。
結果を見るときは最新の実行を開いてください。

| ジョブ | PR と [main への push](../../.github/workflows/ci-push.yml) で共通の検証 | PR で追加する検証 |
| --- | --- | --- |
| [commit-stage](../../.github/actions/commit-stage/action.yml) | 型チェック、ビルド、単体テスト、CI 用テスト | [Preview の照合](deployment.md#preview-の照合)と[スモークテスト](../features/preview-smoke.feature.md) |
| [acceptance-stage](../../.github/actions/acceptance-stage/action.yml) | 結合テストとローカルでのブラウザー受入テスト | 前段で照合した Preview でも読者の操作を確認 |
| `pass` | 両ステージが成功したときだけ成功 | なし |

失敗した場合は、`pass` の前に失敗したステージを開きます。
[テストの実行方法と診断情報](testing.md)と[PR 検証の受入条件](../features/pr-validation.feature.md)を参照してください。

### Codex の自動承認を確認する

[承認ワークフロー](../../.github/workflows/approve-codex-review.yml)は、Codex Review Summary の作成・編集と `ci-pr` の完了時に PR ごとに直列で実行します。
CI の成否にかかわらず、次の条件をすべて満たすと `github-actions[bot]` が承認します。

1. 最新の Codex Review Summary の表で Code Review と Security Review が両方とも `Completed` になっている。
2. PR に Codex の 👍 リアクションがある。
3. Summary の `codex-review-state:v1` にある両レビューの `commit_sha` が、現在の PR の HEAD と完全な 40 桁の SHA で一致する。
4. 同じ PR の同じ SHA に `github-actions[bot]` の `APPROVED` または `DISMISSED` の履歴がない。

GitHub API の `user.login` で Codex を識別し、コメント ID が最大の Summary を使います。
判定は [gh-settings の承認条件](https://github.com/daiksud/gh-settings/pull/554)に沿っています。
動作例は[自動承認のテスト](../../tests/ci/test_codex_approval.py)にあります。

#### 承認されないとき

| 状態 | 確認すること |
| --- | --- |
| レビューが未完了 | その実行では承認を保留します。次の Summary 更新か `ci-pr` 完了を確認します。 |
| 両方完了しているが 👍 がない | 30 秒ごとに最大 6 回、Summary とリアクションを再確認します。待機終了後に 👍 が付いても、それだけでは起動しません。 |
| SHA の欠落、不正、重複、不一致 | 表の短縮 SHA では判定できません。最新の Summary のメタデータと PR の HEAD を確認します。 |
| 同じ SHA で承認済み、または承認が取り消されている | レビュー履歴を全ページ確認します。本文のマーカーは不要で、同じ HEAD で再レビューしても取り消された承認は復活しません。 |
| API 呼び出しに失敗した | ワークフローが失敗します。レビュー履歴を取得できない場合も承認を送信しません。 |

両レビューの完了と 👍 が揃うと HEAD を 1 回取得し、照合した SHA を `commit_id` として送信します。
応答の承認状態と SHA も確認します。送信直前に Summary や 👍 を再取得しません。
履歴の確認と承認の送信は別操作のため、その間の変更は検知できません。途中で push されても承認対象は確認済みの SHA のままです。

### マージ条件を確認する

自動承認は承認の取り消しやマージを行いません。マージ先のブランチ、時刻、receipt、指摘フラグ、過去のレビュー依頼や変更要求は自動承認の追加条件に含みません。
マージ先が更新されても同じ HEAD の Summary と 👍 を再利用できるため、承認だけでは最新の差分全体がレビューされたか判断できません。

マージ前に [default ルールセット](https://github.com/daiksud/daiksud-me/rules/23758136) と適用対象、バイパス権限を確認します。
`main` に有効なルールは GitHub CLI でも取得できます。

```sh
gh api repos/daiksud/daiksud-me/rules/branches/main
```

承認 1 件、コードオーナーのレビュー、古い承認の失効、スレッドの解決、`main` との同期、必須チェック `pass`、`preview` へのデプロイ成功、CodeQL とコード品質の判定を確認します。
[承認の失効](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches#require-pull-request-reviews-before-merging)と[必須チェックの同期条件](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#require-status-checks-to-pass-before-merging)は別々に判定されます。

### ワークフローの起動権限

GitHub の **Settings → Actions → Policies** で全ワークフローに依存ロックとイベント制限を適用します。
管理者に加え、次のファイルに限り表のボットからのイベントを受け付けます。

| `.github/workflows/` 内のファイル | 起動できるボット |
| --- | --- |
| `ci-pr.yml`、`prlint.yml` | Dependabot、Devin |
| `labeler.yml`、`settings-pr.yml`、`record-cloudflare-deployment.yml` | Dependabot |
| `approve-codex-review.yml` | Codex、Cloudflare、Dependabot、Devin |

その他のファイルは管理者のみが起動できます。ファイル名を変えるときは、許可リストと管理者限定ポリシーの除外パターンを一緒に更新します。
起動ポリシーの評価後、各ジョブの `if` が送信元と内容に基づいて承認やデプロイ記録の対象を判定します。
