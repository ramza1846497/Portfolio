# Wi-Fi帰宅アナウンス 🚃

スマホが家のWi-Fiにつながると、家のスピーカーから駅のアナウンス風の音声が流れます。

- **帰宅したとき**: チャイム →「まもなく、1番線に、Annが到着します。お出迎えの方は、玄関までお越しください。」
- **出かけたとき**:「Annが発車しました。次は、コンビニ前です。」

ネタツールですが、PCに常駐させて放置しても安定して動くように作っています。

| 項目 | 内容 |
|---|---|
| 動かすPC | **Windows 10 / 11**（Linuxでも動きます → [Linuxで動かす](#linuxで動かす-systemd)） |
| スピーカー | HDMIでつないだテレビ・モニタ（Windowsで鳴らせる出力ならどれでも可） |
| 音声合成 | VOICEVOX（推奨）→ 無ければ Open JTalk → それも無ければ Windows標準の音声、の順に自動で切り替え |
| 在宅検知 | LANにARP要求を送り、スマホのMACアドレスが応答するかを30秒ごとに確認 |

> ⚠️ **WSL2では動きません。** WSL2の中からは家のLANのMACアドレスが見えないため、
> 必ず **Windows側にインストールしたPython** で動かしてください。

---

## 目次

1. [セットアップ手順（Windows）](#セットアップ手順windows)
2. [スマホのMACアドレスとプライベートアドレスの注意](#スマホのmacアドレスとプライベートアドレスの注意)
3. [設定ファイル config.yaml](#設定ファイル-configyaml)
4. [在宅判定の仕組み](#在宅判定の仕組み)
5. [コマンド一覧](#コマンド一覧)
6. [困ったとき](#困ったとき)
7. [Linuxで動かす (systemd)](#linuxで動かす-systemd)

---

## セットアップ手順（Windows）

上から順番に実行してください。コマンドはすべて **PowerShell** で打ちます。

### 1. Python をインストールする

1. <https://www.python.org/downloads/windows/> から **Python 3.12**（3.10以上なら可）のインストーラーを取得
2. インストール画面で **「Add python.exe to PATH」にチェック** を入れて Install
3. PowerShell を開いて確認:
   ```powershell
   py --version
   ```
   `Python 3.12.x` のように表示されればOK。

### 2. このツールを置く

このリポジトリを `git clone` するか、ZIPでダウンロードして展開し、
`wifi-arrival-announcer` フォルダに移動します。

```powershell
cd C:\path\to\Portfolio\wifi-arrival-announcer
```

> 以降のコマンドはすべてこのフォルダで実行します。

### 3. 仮想環境を作ってライブラリを入れる

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

`requirements.txt` には設定ファイル読み込み用の `PyYAML` と、
VOICEVOXが無いときに使う Open JTalk（`pyopenjtalk-plus`）が入っています。

> `pyopenjtalk-plus` のインストールに失敗した場合は、VOICEVOX（次の手順）を入れれば
> そのまま使えます。両方無い場合も、Windows標準の日本語音声で最低限読み上げます。

### 4. VOICEVOX をインストールする（推奨）

1. <https://voicevox.hiroshiba.jp/> から Windows 版をダウンロードしてインストール
2. VOICEVOX を一度起動し、利用規約に同意する
3. **VOICEVOXを起動している間**、このツールはVOICEVOXの声で読み上げます

VOICEVOXのアプリを毎回起動しておくのが面倒な場合は、`config.yaml` の
`tts.voicevox.engine_path` にエンジン本体のパスを書くと、必要なときに裏で自動起動します。

```yaml
tts:
  voicevox:
    # 最近のVOICEVOX（0.20以降）の既定のインストール先
    engine_path: '%LOCALAPPDATA%\Programs\VOICEVOX\vv-engine\run.exe'
    # 古いバージョンの場合: '%LOCALAPPDATA%\Programs\VOICEVOX\run.exe'
```

> VOICEVOXの音声を使う場合は、各キャラクターの利用規約に従ってください。
> 家の中で鳴らすだけなら問題ありませんが、録音を公開する場合は
> 「VOICEVOX:春日部つむぎ」のようなクレジット表記が必要です。

### 5. HDMIのスピーカーから音が出るようにする

1. テレビ/モニタの入力をこのPCに切り替え、テレビの音量を上げておく
2. Windowsの **設定 → システム → サウンド → 出力** で、HDMIのデバイス
   （例:「LG TV (NVIDIA High Definition Audio)」「Intel(R) Display Audio」など）を選ぶ
3. タスクバーのスピーカーアイコンから何か音を鳴らして、テレビから聞こえることを確認

このツールは既定では **Windowsの「既定の出力デバイス」** から鳴らします。
普段はPCのスピーカーを既定にしたまま、アナウンスだけHDMIで鳴らしたい場合は
[出力デバイスを指定する](#アナウンスだけ別のスピーカーで鳴らしたい) を参照してください。

### 6. スマホのMACアドレスを調べる

[スマホのMACアドレスとプライベートアドレスの注意](#スマホのmacアドレスとプライベートアドレスの注意)
を読んで、**家のWi-Fiに接続しているときのMACアドレス** をメモします。

### 7. 設定ファイルを作る

```powershell
copy config.example.yaml config.yaml
notepad config.yaml
```

最低限、`members` の `name` / `reading` / `macs` を書き換えて保存します。

```yaml
members:
  - name: Ann
    reading: アン
    macs:
      - "a4:5e:60:12:34:56"   # ← 手順6で調べたMACアドレス
    line: 1
```

### 8. 動作環境をチェックする

```powershell
.\.venv\Scripts\python.exe -m announcer --check
```

`[音声合成]` のどれかが `OK`、最後に `問題なし` と出ればOKです。

### 9. テストモードで音を鳴らす ✅

実際の検知なしに、アナウンスだけを流します。

```powershell
.\.venv\Scripts\python.exe -m announcer --test-arrive --ignore-night
.\.venv\Scripts\python.exe -m announcer --test-leave --ignore-night
```

- テレビからチャイムと「まもなく、1番線に、…」が聞こえれば成功です
- 家族の分を試すときは名前を付けます: `--test-arrive Bob`
- `--ignore-night` を外すと、夜間モードの時間帯は設定どおり静かに（またはミュートに）なります
- 鳴らさずにWAVファイルに保存したいときは `--output-wav test.wav`

### 10. スマホが検知できるか確認する

スマホの画面をつけた状態で（スリープ中は応答しないことがあるため）、LANを1回スキャンします。

```powershell
.\.venv\Scripts\python.exe -m announcer --scan
```

```
IPアドレス        MACアドレス          備考
192.168.1.1      00:11:22:33:44:55
192.168.1.23     a4:5e:60:12:34:56  ★ Ann
...
```

自分のスマホに **★ 名前** が付いていればOKです。
見つからない場合は [困ったとき](#困ったとき) を参照してください。

### 11. 手動で常駐させて、Wi-Fiオフ→オンを試す ✅

```powershell
.\.venv\Scripts\python.exe -m announcer
```

画面にログが流れ始めます（`Ctrl + C` で終了）。

1. 起動直後: `状態変化: Ann 不明 → 在宅`（起動時は**アナウンスしません**）
2. スマホのWi-Fiをオフにする
3. **約10分後**（`grace_minutes` の時間）:
   `状態変化: Ann 在宅 → 外出` → 「Annが発車しました。次は、〇〇です」
4. スマホのWi-Fiをオンにする
5. **30秒以内**（`scan_interval_seconds`）: チャイム →「まもなく、1番線に、Annが到着します…」

> 10分待つのが長いときは、一時的に `config.yaml` の `grace_minutes: 1` にして試し、
> 確認できたら元に戻してください。

### 12. 常駐化（タスクスケジューラに登録）

PowerShellを **管理者として実行** して（スタートメニューで PowerShell を右クリック →
「管理者として実行」）、このフォルダで次を実行します。

```powershell
cd C:\path\to\Portfolio\wifi-arrival-announcer
powershell -ExecutionPolicy Bypass -File scripts\windows\install_task.ps1
```

登録されるタスク `WifiArrivalAnnouncer` の内容:

| 設定 | 内容 | 理由 |
|---|---|---|
| ログオン時に起動（30秒遅延） | Wi-Fiやオーディオの準備を待ってから開始 | |
| 「ユーザーがログオンしているときのみ実行」 | | ログオンしていないと**音が出せない**ため |
| 「最上位の特権で実行する」 | 管理者権限 | ARPキャッシュを消して、外出をすばやく検知するため |
| 5分ごとに再チェック | 落ちていたら起動し直す | 常駐の保険 |
| 新しいインスタンスを開始しない | 二重起動しない | |
| 実行時間の制限なし | | |

ウィンドウは出ず、裏で動きます。ログは `logs\announcer.log` に出ます。

```powershell
# 状態を見る
Get-ScheduledTask WifiArrivalAnnouncer | Get-ScheduledTaskInfo
# ログの最後を見続ける
Get-Content .\logs\announcer.log -Tail 30 -Wait -Encoding UTF8
# 止める / 再開する
Stop-ScheduledTask  WifiArrivalAnnouncer
Start-ScheduledTask WifiArrivalAnnouncer
# 登録を解除する（管理者PowerShellで）
powershell -ExecutionPolicy Bypass -File scripts\windows\uninstall_task.ps1
```

> `config.yaml` を書き換えたら `Stop-ScheduledTask` → `Start-ScheduledTask` で反映されます。

<details>
<summary>スクリプトを使わずに、タスクスケジューラの画面から手で登録する場合</summary>

1. 「タスク スケジューラ」を開き、右側の **タスクの作成**
2. **全般** タブ
   - 名前: `WifiArrivalAnnouncer`
   - 「ユーザーがログオンしているときのみ実行する」を選択
   - 「最上位の特権で実行する」にチェック
3. **トリガー** タブ → 新規 → 「ログオン時」、遅延時間 30秒
4. **操作** タブ → 新規 → 「プログラムの開始」
   - プログラム: `C:\path\to\wifi-arrival-announcer\.venv\Scripts\pythonw.exe`
   - 引数: `-m announcer --config C:\path\to\wifi-arrival-announcer\config.yaml`
   - 開始(作業フォルダー): `C:\path\to\wifi-arrival-announcer`
5. **条件** タブ → 「コンピューターをAC電源で使用している場合のみ…」のチェックを外す
6. **設定** タブ
   - 「タスクを停止するまでの時間」のチェックを外す
   - 「タスクが失敗した場合の再起動の間隔」1分、回数 999
   - 「タスクが既に実行中の場合」→「新しいインスタンスを開始しない」
7. OK → 作成したタスクを右クリック →「実行する」
</details>

### 13. PCの電源設定

PCがスリープすると検知も止まります。**設定 → システム → 電源** で

- 「次の時間が経過した後、デバイスをスリープ状態にする」→ **なし**

にしてください。また、テレビ/モニタが省電力で**スタンバイに入ると HDMI の音も出なくなる**機種が多いです。
アナウンスを聞きたい時間帯は画面の電源も切れないようにするか、テレビ側の自動電源オフを無効にしてください。

---

## スマホのMACアドレスとプライベートアドレスの注意

### プライベートアドレス（MACランダム化）とは

最近のスマホは、プライバシー保護のため **Wi-Fiごとに本物とは違う「ランダムなMACアドレス」** を使います。

- 多くの場合、**同じWi-Fi（家のWi-Fi）では同じランダムアドレスを使い続ける** ので、そのままでも使えます
- ただし次の場合はアドレスが変わり、検知できなくなります
  - iPhone で「プライベートWi-Fiアドレス」が **ローテーション** になっている（iOS 18以降。定期的に変わる）
  - Wi-Fiの設定を「このネットワーク設定を削除」してつなぎ直した
  - スマホを初期化・機種変更した
  - Android の開発者向けオプションで「非永続的なMACランダム化」を有効にした

**おすすめ**: 家のWi-Fiだけ、プライベートアドレスを「固定」または「オフ（端末のMACを使う）」にする。

`--scan` / `--check` の結果で「プライベート(ランダム)アドレス」と表示されるのは、
このランダム化されたアドレスです（それ自体は問題ありません。変わってしまうことだけ注意）。

### iPhone での確認・設定

1. **設定 → Wi-Fi** → 家のWi-Fiの右の **ⓘ**
2. **プライベートWi-Fiアドレス** を **「固定」** または **「オフ」** にする（iOS 17以前はオン/オフのみ → どちらでも可）
3. 同じ画面の **「Wi-Fiアドレス」** がMACアドレスです（例 `A4:5E:60:12:34:56`）

### Android での確認・設定（機種によって名前が少し違います）

- **Pixel など**: 設定 → ネットワークとインターネット → インターネット → 家のWi-Fiの ⚙ →
  「プライバシー」を **「デバイスのMACを使用」**（または「ランダムMACを使用」のままでも可） →
  同じ画面の「ネットワークの詳細」の **MACアドレス**
- **Galaxy**: 設定 → 接続 → Wi-Fi → 家のWi-Fiの ⚙ → 詳細 →
  「MACアドレスタイプ」を **「スマートフォンのMAC」** → 表示されている **MACアドレス**

> 設定を変えると一度Wi-Fiが切れてつなぎ直します。**変更したあとに表示されるアドレス** をメモしてください。

### それでも分からないとき

- スマホの画面をつけたまま `python -m announcer --scan` を実行し、スマホのIPアドレス
  （スマホのWi-Fi詳細画面に出ている `192.168.x.x`）と同じ行のMACアドレスを使う
- ルーターの管理画面の「接続中の機器一覧」で確認する

MACアドレスの書き方は `A4:5E:60:12:34:56` / `a4-5e-60-12-34-56` / `a45e60123456` どれでもOKです。

---

## 設定ファイル config.yaml

`config.example.yaml` にすべての項目とコメントがあります。主なものは:

| 項目 | 既定値 | 説明 |
|---|---|---|
| `members[].name` | | ログに出す名前 |
| `members[].reading` | name | 読み上げ用の読み。英字の名前はカタカナで書くと自然に読みます |
| `members[].macs` | | MACアドレス（スマホ2台持ちなら複数書く） |
| `members[].line` | 1, 2, … | 「〇番線」の番号 |
| `members[].grace_minutes` | 共通設定 | この人だけ猶予時間を変える |
| `presence.scan_interval_seconds` | 30 | スキャン間隔（秒） |
| `presence.grace_minutes` | 10 | この時間見えなかったら外出とみなす |
| `night_mode.start` / `end` | 23:00 / 07:00 | 夜間モードの時間帯（日またぎOK） |
| `night_mode.action` | quiet | `quiet`=音量を `volume` 倍に下げる / `mute`=鳴らさない（ログには残る） |
| `night_mode.chime` | false | 夜間にチャイムを鳴らすか |
| `tts.engine` | auto | `auto` / `voicevox` / `openjtalk` / `sapi` |
| `tts.voicevox.speaker` | 8 | 話者ID。`--list-speakers` で一覧 |
| `audio.device` | null | null=Windowsの既定の出力。`"HDMI"` などで名前指定（要 sounddevice） |
| `audio.lead_silence_seconds` | 1.0 | 先頭の無音。テレビが音の頭を切る場合は 1.5〜2.0 に |
| `chime.arrive` / `depart` | true / false | 到着時・発車時にチャイムを鳴らすか |

### 文言を追加する

`announcements` に好きなだけ追加できます。毎回ランダムに選ばれます（同じ人に同じ文言が2回続かないようにしています）。

```yaml
announcements:
  arrive:
    - "まもなく、{line}番線に、{name}が到着します。お出迎えの方は、玄関までお越しください。"
    - "{time}、{name}、定刻どおり到着です。"
    - "ご案内します。{name}は、{line}番線に到着しました。お忘れ物のないよう、ご注意ください。"
  depart:
    - "{name}が発車しました。次は、{next}です。"
  next_stations: [コンビニ前, 駅前, 会社]
```

| 差し込み | 内容 |
|---|---|
| `{name}` | 名前（読み上げ時は `reading` が使われる） |
| `{line}` | 番線 |
| `{next}` | `next_stations` からランダムに1つ（同じ文の中では同じ駅） |
| `{time}` | 現在時刻（例: 18時5分） |

### 家族を追加する

`members` に人を増やすだけです。番線を分けると誰が帰ってきたか分かりやすくなります。

```yaml
members:
  - name: Ann
    reading: アン
    macs: ["a4:5e:60:12:34:56"]
    line: 1
  - name: Bob
    reading: ボブ
    macs: ["3c:22:fb:00:11:22"]
    line: 2
    next_stations: [学校, 塾, 公園]
```

### アナウンスだけ別のスピーカーで鳴らしたい

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-optional.txt
.\.venv\Scripts\python.exe -m announcer --check   # 出力デバイス一覧が出る
```

一覧に出たデバイス名の一部を `audio.device` に書きます。

```yaml
audio:
  device: "LG TV"     # 例。"HDMI" や "NVIDIA" など、名前に含まれる文字ならOK
```

---

## 在宅判定の仕組み

| いまの状態 | スキャン結果 | 次の状態 | アナウンス |
|---|---|---|---|
| 不明（起動直後） | 見えた | 在宅 | なし |
| 不明（起動直後） | 猶予時間ずっと見えない | 外出 | なし |
| 在宅 | 猶予時間ずっと見えない | 外出 | 「〇〇が発車しました」 |
| 外出 | 見えた | 在宅 | チャイム＋「まもなく〇番線に…」 |

- **スキャン方法**: サブネット内の全アドレス（例 192.168.1.1〜254）にWindows標準の
  `SendARP` でARP要求を並列に送り、返ってきたMACアドレスを集めます。追加のドライバは不要です。
  管理者権限があるときは、毎回ARPキャッシュを消してから調べます（古いキャッシュで
  「もういないのに居る」と判定されるのを防ぐため）。
- **猶予時間**: スマホは画面オフ中にWi-Fiの応答をサボることがあるため、
  **最後に見えてから `grace_minutes` 分** 見えなかったときだけ外出と判定します。
  一瞬でも見えれば猶予はリセットされます。
- **起動直後はアナウンスしません**。起動時に在宅か外出かは分からないので、
  最初の判定（不明→在宅 / 不明→外出）は静かに状態だけ決めます。
- **状態の保存**: `state.json` に状態を保存し、猶予時間以内の再起動なら前の状態を引き継ぎます
  （数分で終わるPCの再起動中に帰宅しても、ちゃんと「到着」を流せます）。
- **ネットワーク障害への備え**: スキャンに失敗した・1台も応答しなかったときは
  判定を変えません（PC側のWi-Fiが切れても全員「発車」にはなりません）。
  PCのスリープなどで長時間スキャンできなかった場合は、復帰後から猶予を数え直します。
- **音声合成の保険**: VOICEVOXが止まっていたら Open JTalk → Windows標準音声の順に代わりの声で読みます。
  一度VOICEVOXで作った文言は `cache\tts` に保存して再利用するので、VOICEVOXが止まっていても同じ声で流れます。
  全部失敗してもチャイムだけは鳴らします。
- **二重起動防止**: 同時に1つしか動きません。

---

## コマンド一覧

`.\.venv\Scripts\python.exe -m announcer` の後ろに付けます。

| オプション | 内容 |
|---|---|
| （なし） | 常駐して検知を始める |
| `--test-arrive [名前]` | 到着アナウンスだけ流す（名前省略時は1人目） |
| `--test-leave [名前]` | 発車アナウンスだけ流す |
| `--ignore-night` | テスト時に夜間モードを無視する |
| `--output-wav PATH` | テスト時、鳴らさずにWAVに保存する |
| `--scan` | LANを1回スキャンして見つかった機器を一覧表示 |
| `--check` | 設定・音声合成・出力デバイスをチェック |
| `--list-speakers` | VOICEVOXの話者IDを一覧表示（VOICEVOX起動中に） |
| `-c PATH` / `--config PATH` | 設定ファイルを指定（既定 `config.yaml`） |
| `-v` | 詳細ログ（スキャンのたびに台数などを表示） |

### ログの例

```
2026-11-29 18:02:11 [INFO] 状態変化: Ann 外出 → 在宅: a4:5e:60:12:34:56 (192.168.1.23) を検出
2026-11-29 18:02:11 [INFO] 発話[到着] Ann: まもなく、1番線に、Annが到着します。お出迎えの方は、玄関までお越しください。
2026-11-29 18:02:12 [INFO] 音声合成: voicevox
2026-11-29 23:40:05 [INFO] 状態変化: Ann 在宅 → 外出: 10.0分間見えません
2026-11-29 23:40:05 [INFO] 発話[発車] Ann: Annが発車しました。次は、コンビニ前です。
2026-11-29 23:40:05 [INFO] 夜間モード(23:00〜07:00)のため音量30%
```

---

## 困ったとき

| 症状 | 対処 |
|---|---|
| `--scan` に自分のスマホが出ない | スマホの画面をつけて再実行。それでも出なければ、PCとスマホが同じWi-Fi（同じ `192.168.x.*`）か確認。ゲスト用Wi-Fiや「プライバシーセパレーター」が有効なSSIDだと見えません |
| 見えるが★が付かない | `config.yaml` のMACアドレスが違います。プライベートアドレスの設定を確認（[注意](#スマホのmacアドレスとプライベートアドレスの注意)） |
| 家にいるのに「発車しました」が流れる | スマホが長時間スリープで応答していません。`grace_minutes` を 15〜20 に増やしてください |
| 出かけたのに「発車」が遅い | 管理者権限なしで動いているとARPキャッシュのせいで数分遅れることがあります。タスク登録スクリプト（最上位の特権）を使ってください |
| 音が鳴らない | `--test-arrive --ignore-night` で確認。Windowsの既定の出力がHDMIになっているか、テレビの入力・音量を確認 |
| 最初の「まもなく」が切れる | テレビがHDMI音声の頭を切っています。`audio.lead_silence_seconds` を 1.5〜2.0 に |
| VOICEVOXの声にならない | VOICEVOXが起動しているか確認（`--check` で `voicevox: OK`）。自動起動したい場合は `engine_path` を設定 |
| タスクで起動すると音が出ない | 「ユーザーがログオンしているときのみ実行する」になっているか確認（ログオンしていない状態では音が出せません） |
| 何が起きているか分からない | `logs\announcer.log` を確認。`-v` を付けて手動起動すると詳細が出ます |
| 夜中にうるさい | `night_mode.action: mute` にすると鳴らさずログにだけ残します |

---

## Linuxで動かす (systemd)

Raspberry Pi や Ubuntu などで動かす場合の手順です。

```bash
sudo apt install -y python3-venv arp-scan
cd ~/wifi-arrival-announcer
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp config.example.yaml config.yaml && nano config.yaml

# 一般ユーザーで arp-scan を使えるようにする（音をユーザーのセッションで鳴らすため root で動かさない）
sudo setcap cap_net_raw,cap_net_admin+eip "$(command -v arp-scan)"

.venv/bin/python -m announcer --check
.venv/bin/python -m announcer --test-arrive --ignore-night
.venv/bin/python -m announcer --scan

# 常駐化（ユーザーサービス）
mkdir -p ~/.config/systemd/user
cp scripts/linux/wifi-announcer.service ~/.config/systemd/user/
#   ↑ WorkingDirectory / ExecStart のパスを自分の置き場所に合わせて編集
systemctl --user daemon-reload
systemctl --user enable --now wifi-announcer
sudo loginctl enable-linger "$USER"      # ログアウト中・再起動後も動かす
journalctl --user -u wifi-announcer -f   # ログを見る
```

- 音は `paplay` / `pw-play` / `aplay` のどれか見つかったもので鳴らします
- Open JTalk は `pyopenjtalk-plus`、または `sudo apt install open-jtalk open-jtalk-mecab-naist-jdic hts-voice-nitech-jp-atr503-m001` でも可
- VOICEVOX は Docker 版エンジン（`voicevox/voicevox_engine`）を `127.0.0.1:50021` で動かせば使えます

---

## 開発者向け

```bash
pip install -r requirements.txt pytest
python -m pytest -q
```

```
announcer/
  main.py       コマンドライン・常駐ループ
  config.py     config.yaml の読み込みと検証
  scanner.py    LANスキャン（Windows SendARP / scapy / arp-scan）
  presence.py   在宅・外出の状態管理（猶予時間・起動時・スキャン空白の扱い）
  speaker.py    チャイム＋読み上げの組み立てと再生キュー
  tts.py        VOICEVOX / Open JTalk / Windows標準音声
  chime.py      正弦波によるオリジナルのチャイム生成
  nightmode.py  夜間モード
  phrases.py    文言のランダム選択と差し込み
  audio.py      WAVの読み書き・加工・再生
scripts/
  windows/install_task.ps1    タスクスケジューラ登録
  windows/uninstall_task.ps1  登録解除
  linux/wifi-announcer.service
```

チャイムは実在の発車メロディ・接近メロディを使わず、ベル風の倍音を重ねた正弦波で
その場で合成したオリジナルの音です。
