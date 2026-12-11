# アクセス統計の運用

`daiksud.me` のアクセスログを Cloudflare Logpush から非公開の R2 Standard バケット `daiksud-me-access-logs` に配信します。GitHub Actions は配信を読み取り、[公開 JSON](../README.md#日別アクセス統計) の差分を Draft PR にします。サイトの Worker に R2 を接続する必要はありません。

## バケットと Logpush を準備する

1. 対象アカウントの Cloudflare Dashboard で **Storage & databases → R2 → Overview** を開き、初回利用時は R2 を有効化します。Logpush の内部向け配信はアカウント全体で月 25 GB まで無料で、以降は非圧縮の配信量に応じて課金されます。R2 の保存容量・操作数にも別途無料枠があります。[R2 の有効化](https://developers.cloudflare.com/r2/get-started/)・[Logpush 料金](https://developers.cloudflare.com/logs/logpush/pricing/)・[R2 料金](https://developers.cloudflare.com/r2/pricing/)
2. 対象アカウントに専用バケットを作り、配信を始める前にバケット全体に14日の有効期限を設定します。`r2.dev` は無効にし、カスタムドメインは接続しません。ライフサイクルによる削除は通常、オブジェクトの有効期限から24時間以内に行われます。[オブジェクトの有効期限](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)

   ```sh
   pnpm exec wrangler r2 bucket create daiksud-me-access-logs --storage-class Standard
   pnpm exec wrangler r2 bucket lifecycle add daiksud-me-access-logs expire-access-logs '' --expire-days 14
   ```

3. このバケットに限定した S3 互換の資格情報を2組作ります。Logpush には **Object Read & Write**、Actions には **Object Read only** を使います。設定用端末では下表の環境変数を用意し、次のコマンドを実行します。設定用の管理トークンと Logpush の書き込みキーは GitHub に登録しません。[R2 資格情報](https://developers.cloudflare.com/r2/api/tokens/)・[Logpush の R2 配信](https://developers.cloudflare.com/logs/logpush/logpush-job/enable-destinations/r2/)

   | 設定用端末の環境変数 | 値 |
   | --- | --- |
   | `CLOUDFLARE_API_TOKEN` | 対象ゾーンの Logs Write と対象アカウントの Workers R2 Storage Read を持つ管理トークン |
   | `CLOUDFLARE_ZONE_ID` | daiksud.me のゾーン ID |
   | `R2_ACCOUNT_ID`、`R2_BUCKET_NAME` | 対象アカウント ID と専用バケット名 |
   | `LOGPUSH_ACCESS_KEY_ID`、`LOGPUSH_SECRET_ACCESS_KEY` | Logpush 用のバケット限定キー |

   ```sh
   node scripts/analytics/setup-logpush.mjs
   ```

   設定スクリプトは公開設定と削除ルールを先に確認し、同名の2つの配信ジョブを作成・更新します。どちらも対象ホストは `daiksud.me`、通信元は `eyeball`、サンプリング率は100%です。

   | R2 プレフィックス | 対象 | 転送するフィールド |
   | --- | --- | --- |
   | `traffic/` | 全リクエスト | 受信時刻、Ray ID、転送量、メソッド、応答ステータス、応答 Content-Type |
   | `pages/` | HTML を 200 で返した GET | 受信時刻、Ray ID、IP、アクセス先パス、リファラー |

## Actions を有効にする

1. GitHub の **Settings → Secrets and variables → Actions** に以下を登録します。

   | 種別 | 名前 | 値 |
   | --- | --- | --- |
   | Variable | `R2_ACCOUNT_ID`、`R2_BUCKET_NAME` | 配信先のアカウント ID とバケット名 |
   | Secret | `R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY` | Actions 用のバケット限定読み取りキー |
   | Variable | `ANALYTICS_FIRST_FULL_DATE` | 両配信への到着を確認した翌日の JST 日付（YYYY-MM-DD） |

2. 両プレフィックスに実データが届いていることと、既知のオブジェクトに対する署名なしの GET が拒否されることを確認します。署名付き URL やログ本文は CI の出力や PR に貼らず、確認にはメタデータと HTTP ステータスを使います。開始日より前のログは初日の集計から除外されます。
3. `main` に反映後、最初の丸一日が終わると毎朝 03:17 JST の実行対象になります。更新 PR の CI・Preview を確認し、手動マージします。GitHub から CI の実行許可を求められた場合は、書き込み権限を持つ人が **Approve workflows to run** を選びます。[収集ワークフロー](../.github/workflows/analytics.yml)

## 再集計と欠損の扱い

手動で再集計するには、Actions の **Collect Cloudflare analytics → Run workflow** で `main` と日本時間の日付を指定します。前日までの13日間、かつ計測開始日以降が対象です。14日目は日付の前半でログが期限切れになり得るため、自動・手動とも既存の集計を維持します。

集計日は各行の `EdgeStartTimestamp` で決めます。ファイル名の日付は配信が遅れるとイベントの日付とずれるため、収集時は両プレフィックスを最後まで読みます。Ray ID と元の受信時刻で再送を照合し、HTML を返したリクエストが2配信で一致する日を集計します。画像だけが届いた日はページ統計が0件になります。入力が空、または2配信が一致しないときは該当日をログに示して保留します。R2 の読み取り・展開・解析に失敗した実行はアーカイブを更新しません。

配信の遅延が続く場合は Cloudflare の Logpush で各ジョブの状態を確認します。Logpush は過去のログをさかのぼって再配信できません。両配信で同時に失われた行や、全通信の配信だけに含まれる行の欠落は、この照合だけでは検出できません。[配信と復旧の仕様](https://developers.cloudflare.com/logs/logpush/)
