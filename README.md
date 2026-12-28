# tinySA と RSP1B で測る FM 送信機のスプリアス

144・430 MHz 帯、50 W 以下の FM（F3E）送信機が対象です。tinySA Ultra ZS405 でスプリアス領域を掃引し、RSP1B で帯域外領域と周波数偏移を測ります。tinySA 単独でも両領域を測定できます。

## 起動

- **tinySA 単独**　Windows の Edge または Chrome で `spurious_measure.html` を開きます。
- **RSP1B 併用**　Windows x64 に [SDRplay API 3.15](https://www.sdrplay.com/downloads/)（DLL と開発用ヘッダー）と [uv](https://docs.astral.sh/uv/) を用意します。受信ソフトを終了し、RSP1B を 1 台接続します。リポジトリ直下で次を実行し、[測定画面](http://127.0.0.1:8765/)を開きます。

~~~powershell
uv sync --locked
uv run --locked tools/rsp1b_deviation.py --app
~~~

この端末は開いたままにします。校正と帯域外の取得には別の端末を使います。終了は Ctrl+C です。HTML を直接開いた場合とローカルサーバー経由では、ブラウザの保存設定と機器の許可が別になります。

## 1　送信経路を確認する

**送信機を測定器に直結しないでください。** 配線は送信停止中に変更します。電力減衰器を使うか、結合器の主線をダミーロードで終端し、測定枝に必要な減衰器を入れます。運用時にも使うフィルタは送信機の直後に入れます。

送信機の最大出力から、測定器までの最小損失を引いて入力を見積もります。5 W は約 37 dBm、経路損失が 70 dB なら約 −33 dBm です。[RSP1B の連続入力上限](https://sdrplay.com/product/rsp1b/)は 0 dBm です。過渡ピークや誤差を含めて各入力定格を十分下回ること、減衰器と終端器の耐電力・放熱、連続送信時間を確認してください。画面の入力チェックは tinySA 用です。

## 2　RSP1B で帯域外を測る

tinySA 単独なら手順 4 に進みます。

1. 送信機を外し、tinySA の自己診断と本体のレベル校正を済ませます。次に ZS405 の CAL OUT と RSP1B を同軸ケーブルでつなぎ、30 MHz を出力します。例の 0.2 は校正用ケーブルの損失 [dB] に置き換えます。

   ~~~powershell
   uv run --locked tools/rsp1b_oob_capture.py --cal-out --cal-cable-db 0.2 --output cal30.json
   ~~~

2. CAL OUT を止めて校正用ケーブルを外し、減衰経路を RSP1B に接続します。無変調 FM で手動送信し、次のコマンドで取得したら PTT を離します。例は 145 MHz、送信端から受信端までの総損失 70 dB です。出力ファイル名は毎回変えます。

   ~~~powershell
   uv run --locked tools/rsp1b_oob_capture.py --fc-hz 145000000 --calibration cal30.json --path-loss-db 70 --output rsp145.csv
   ~~~

**電力の基準**　[CAL OUT の 30 MHz 基本波](https://tinysa.org/wiki/pmwiki.php?n=TinySA4.TechnicalDescription)は公称 −36.5 dBm（50 Ω）です。測定時と校正時で受信利得が異なります。上の例は API の利得差を使うため、絶対電力は参考値です。

- 利得差を実測した場合は `--gain-delta-db` に「測定時の利得 − 校正時の利得」[dB] を指定します。校正と測定では同じ個体、基準レベル、FFT 条件を使います。
- 校正ファイルと経路損失を両方省くと相対値のみを保存します。この場合は別途 tinySA で測った無変調搬送波を基準に選べます。両測定の送信電力をそろえてください。
- 受信は純正 API を使い AGC を切ります。[RSP Spectrum Analyser 1.21.1](https://www.spectrumanalyser.co.uk/RSP-Spectrum-Analyser-User-Manual%20V1.21.1.pdf) の基準レベルに応じた利得設定を参考にしています。読み込める CSV は付属ツールの形式です。

## 3　FM の入力レベルを自動調整する

減衰経路は RSP1B に接続したままにします。無線機のマイク入力と PC を AIOC などでつなぎます。**PTT は手動です。調整音が止まっても送信は続きます。**

1. 測定画面で送信機の型式・製造番号、送信周波数、変調音の出力先、本測定の変調信号を選びます。最大偏移は無線機の設定に合わせます。音量上限は調整後の信号にも適用します。
2. 「自動調整を開始」を押し、画面の案内に従って送信します。1 kHz 正弦波の音量を変え、偏移を最大値の 70 % に合わせます。最大偏移 ±5 kHz なら目標は ±3.5 kHz です。
3. 完了・中止・異常時は直ちに PTT を離します。調整は最長 30 秒です。完了時には偏移と音量を控えます。失敗時は前の音量が残ります。無信号、過負荷、偏移が増えない場合は、配線、減衰量、音声入力とリミッターを確認します。

[JARD 測定資料の表 5](https://www.jard.or.jp/warranty/kihondata/spurious_measurement_method.pdf)に合わせ、疑似音声を選んだ場合は調整後の正弦波からデジタル信号の実効値を 10 dB 上げます。正弦波を選んだ場合は調整値をそのまま使います。出力先や OS の音量、無線機の設定を変えたら再調整してください。マイク端子での実効値とクリッピングは別途確認します。調整後はページを閉じずに測定してください。周波数や音量などの設定が一致すると、事前調整の記録が測定 CSV の `mod_note` に残ります。

偏移計は 100 ms ごとに受信 IQ の位相差から搬送波のずれと 1 kHz の偏移を分けます。最大偏移の 68～72 % に 4 回続けて入ることを調整完了の目安とします。これはソフトの停止条件です。実機での精度は未検証です。

## 4　tinySA で測定して保存する

1. 送信停止を確認し、減衰経路を tinySA の RF 入力につなぎます。単独測定では先に本体の自己診断とレベル校正を済ませます。
2. 「tinySAに接続」で機種を確認し、保存先、測定者、送信機の型式・製造番号、周波数、電力、外付け ATT、ケーブル損失を入力します。AIOC で自動設定する機種では送信出力も確認します。
3. 帯域外の測定器と帯域を選び、送信せずにベースラインと掃引時間を確認します。測定器や校正、掃引条件を変えたらベースラインを取り直します。
4. 画面方式で「スプリアス領域を変調する」を有効にし、フィルタの有無に合う測定ボタンを押します。併用時は手順 2 の CSV を選びます。画面に従って送信し、終了後に送信停止を確認します。フィルタや出力を変えた場合は両領域を測り直します。

## 5　測定結果を確認する

|帯域|帯域外の判定範囲（搬送波の両側）|広域の掃引設定|
|---|---|---|
|144 MHz|20～100 kHz|100 kHz～1.5 GHz|
|430 MHz|15～75 kHz|30 MHz～3 GHz|

- 144 MHz 帯では JARD 資料の表 4 にある 9 kHz 以上 100 kHz 未満が未測定です。全域 1 画面は 450 点、RBW 100 kHz です。表 6 の区間別 RBW と異なり、点間の信号を見落とすことがあります。高調波や除外点は狭い範囲で再測定します。
- RSP1B の既定値は 2.048 MS/s、Hann 窓 32768 点、電力平均 32 回、等価雑音帯域幅約 93.75 Hz です。掃引式の RBW 100 Hz・ピーク検波とは応答が異なります。
- 推定電力や相対値だけでは、相対限度を超えた場合を除いて帯域外は「判定不可」です。「見なし合格」や雑音床で判定できない点は、測定 CSV の `point_status` と原画像を照合します。

## 6　成績書と基本保証

[成績書作成画面](http://127.0.0.1:8765/spurious_report.html) または `spurious_report.html` で `Spurious_Measurements` の親フォルダを選びます。製造番号、測定日、測定者、出力、フィルタ、両領域の画像を確認し、PDF・Word・CSV を保存します。F7W などを代表して F3E を測ったときだけ代表測定の注記を選びます。

[JARD の手続き案内](https://www.jard.or.jp/warranty/)で保証の要否と機器リストを確認します。開局・増設・取替で保証が必要な場合は基本保証です。免許済みの旧規格機を継続使用する場合はスプリアス確認保証の対象を確認します。

- [非掲載機の取扱い](https://jard.or.jp/warranty/kihondata/Handling%20of%20custom-built%20or%20non-listed%20transmitters.pdf)で自作機・キット・メーカー製・改造機の区分と必要資料を確認します。主要な 1 波の両領域の管面画像を求められたら、未測定区間や RSP1B の再描画グラフの扱いを事前に照会します。
- [基本保証手続きガイド](https://jard.or.jp/warranty/kihondata/guidance_01.pdf)に沿って測定器名、日付、測定者氏名を記録します。測定条件の記入には EQUIPMENT_NOTE.docx を使えます。
- [電子申請](https://www.jard.or.jp/warranty/kihonmail/index.html)では工事設計書まで入力してデータを保存し、確認画面の PDF と必要資料を JARD に提出します。保証書が届いたら保存した申請データに添付し、本人が総合通信局へ送信します。

### 書面で申し込む場合

成績書作成画面の「5. 基本保証の書面申込」で個人局の開局・変更を選びます。測定 CSV がなくても使えます。

1. 申請者と送信機を入力します。開局は第 1 送信機から順に、変更は対象の送信機番号を指定します。保存フォルダを選んだ場合は型式・製造番号を転記できます。定格出力と発射可能な範囲は仕様書で確認します。
2. 自作機は「送信機系統図を作成」で各段を矢印でつなぎ、印刷または PDF 保存します。メーカー・販売者の系統図が必要な場合は、その原図を添付します。
3. [JARD の書面申込ページ](https://www.jard.or.jp/warranty/kihondoc/index.html)の申請書・保証願書（Excel）と、該当時は誓約書（Word）を保存し、編集前の原本をまとめて選びます。工事設計書は 3 台ごと、保証願書は開局 10 台・変更 9 台ごとに分けて ZIP に保存します。最初の工事設計書は申請書の 3 ページ目、追加分は「工事設計書_2.xlsx」以降に入ります。
4. 展開後に日付・免許番号・申請内容・チェック欄・署名などを補い、印刷範囲を確認します。固定局の安全施設や二次業務の確認書は別途記入してください。画面の一覧で印紙・返信用封筒・払込証明・追加資料を確認し、JARD に郵送します。

### 公開事例

[UV-K5 の申請](https://nheroshi.blogspot.com/2026/03/uv-k5cw-jard.html)では [tinySA Ultra で広域](https://nheroshi.blogspot.com/2026/02/uv-k5_21.html)、[RSP1 で帯域外](https://nheroshi.blogspot.com/2026/02/uv-k5.html)を測定しています。筆者には [RSP1 互換基板の使用記録](https://nheroshi.blogspot.com/2022/07/sdrplay-rsp1tcp.html)もありますが、同一個体かは不明です。

- FM 機の測定と保証書受領　[JP3DGT・UV-K5](https://jp3dgt.blog.fc2.com/blog-entry-841.html)、[JP3FHM・UV-K1](https://note.com/jp3fhm/n/n10ba3fcbd131)
- 複数台の増設と書類補正　[JH1LHV・UV-K1、UV-K5、µSDX](https://www.jh1lhv.tokyo/entry/2026/10/18/175937)
- HF 機の測定例　[JN4JXL・(tr)uSDX](https://jn4jxl.hatenablog.com/entry/2024/04/08/205847)、[JJ1IZW・QMX](https://www.youtube.com/watch?v=uQbrSesYH48)、[ADX-S](https://lab.ar90n.net/posts/2025-10-19-jard-cert-for-adx-s.html)

## 動作確認とライセンス

模擬データでの確認には Node.js と上記の SDK を使います。

~~~powershell
uv run --locked tools/test_rsp_oob.py
node tools/test_g227_modulation.cjs
~~~

[ja2izu/zs407-spurious v0.8.4](https://github.com/ja2izu/zs407-spurious/tree/849744f84aade49cfe2a51ad34811ec6652fa49c) の派生版です。疑似音声には [cho45/pseudo-audio-signal](https://github.com/cho45/pseudo-audio-signal/tree/fa3860a9cf1ef521d7a3aa12697745c7b97019ed) のフィルタ係数と処理を使用しています。いずれも MIT License（LICENSE、LICENSE-pseudo-audio-signal）です。
