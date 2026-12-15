# kofun

招待された人だけが使える、小さなSNSです。

- **招待制**: 管理者が発行した招待コード (1回限り・有効期限つき) がないと登録できません
- **メンバー以外には何も見えない**: ログインしていないと、ログイン画面と登録画面しか表示されません (検索エンジンにも載せません)
- 投稿 (500文字まで)、返信、いいね、`@メンション`、URL の自動リンク
- プロフィール (表示名・自己紹介)、メンバー一覧、パスワード変更
- 管理画面: 招待コードの発行・取り消し、メンバーの利用停止・再開
- スマホ表示・ダークモード対応

## 必要なもの

- Node.js 20 以上
- データベースは手元では `data/kofun.db` (SQLite) を自動で作ります。本番では [Turso](https://turso.tech) (SQLite 互換・無料枠あり) を使います

## はじめ方

```sh
npm install
npm run create-admin -- <ユーザー名> <パスワード> [表示名]   # 最初の管理者を作る
npm start                                                     # http://localhost:3000
```

1. 管理者でログインし、右上の「管理」を開く
2. 「招待コードを発行」で発行し、表示された登録リンクを招待したい人に送る
3. 相手はリンクを開いてユーザー名とパスワードを決めれば参加完了

招待できるのは管理者だけです。

## 設定 (環境変数)

| 変数 | 既定値 | 説明 |
| --- | --- | --- |
| `PORT` | `3000` | 待ち受けポート |
| `DATABASE_URL` | `file:data/kofun.db` | データベースの場所。Turso なら `libsql://...` |
| `DATABASE_AUTH_TOKEN` | | Turso のトークン |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | | ユーザーが0人のとき、起動時にこの管理者を作る |
| `SITE_NAME` | `kofun` | 画面に表示するサイト名 |
| `NODE_ENV` | | `production` にすると Cookie に `Secure` が付きます (HTTPS で公開するときは必ず設定) |
| `TRUST_PROXY` | | リバースプロキシの後ろで動かすとき `1` などを設定 (ログイン失敗の回数制限を正しい IP で数えるため) |

## 無料で公開する (Render + Turso)

Render の無料プランはサーバーのファイルが再起動のたびに消えるので、データは Turso に置きます。どちらもクレジットカードなしで始められます。

### 1. Turso でデータベースを作る

1. https://turso.tech で GitHub アカウントでサインアップ
2. ダッシュボードで **Create Database** (名前は `kofun` など、リージョンは Tokyo があれば Tokyo)
3. データベースの画面で次の2つを控える
   - **URL** (`libsql://kofun-xxxx.turso.io` の形)
   - **Create Token** で作ったトークン

### 2. Render でサーバーを作る

1. https://render.com で GitHub アカウントでサインアップ
2. **New → Blueprint** を選び、このリポジトリ (`hoshikuzu-games/kofun`) を選ぶ
3. 入力を求められる4項目を入れて **Apply**
   - `DATABASE_URL`: Turso の URL
   - `DATABASE_AUTH_TOKEN`: Turso のトークン
   - `ADMIN_USERNAME`: 自分のユーザー名 (英数字と _)
   - `ADMIN_PASSWORD`: 自分のパスワード (8文字以上)
4. 数分待つと `https://kofun-xxxx.onrender.com` のような URL が出ます。これが SNS のリンクです

### 無料プランの注意

- 15分アクセスがないとサーバーが眠り、次に開いたとき起動に 1分ほどかかります (データは Turso にあるので消えません)
- 公開は HTTPS で自動的に行われます

## テスト

```sh
npm test
```
