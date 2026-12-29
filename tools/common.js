'use strict';

const APP_VERSION = '0.8.4-rsp1b.3';

const CONFIG = {
  // ZS407・ZS405 実機で version/info/rbw/scan/capture の応答を確認（2026-12-14）
  serial: {
    baudRate: 115200,          // USB CDC のため実質無関係（未確認）
    prompt: 'ch> ',            // tinySA シェルのプロンプト（実機で確認）
    defaultTimeoutMs: 10000,
    scanTimeoutMs: 180000,     // 1回の scan の最大待ち時間
    captureTimeoutMs: 30000
  },
  maxPointsPerScan: 450,       // Ultra系の最大点数（ZS407 実機で 450 点取得を確認）
  scanOutmask: 3,              // 出力は「周波数 値 0.0」の3列（実機で確認．先頭2列を使用）
  internalAttenuate: 23,       // 内蔵アッテネータ初期値 [dB]（auto は内部反射が出るため固定）．v0.8.2：25 → 23
  internalAttenuateMin: 0,     // 設定できる範囲（ZS407 実機で 20/25/28/30dB を使用．2026-12-15）
  internalAttenuateMax: 30,
  internalAttenuateWarnBelow: 20, // これ未満は警告（少なくとも 20dB 必要）
  options: {                   // 測定方式の切り替え（画面のチェックボックス）．RBW を途中で変える方式が規定上認められるかは未確認
    rbwAbove1G: { rbwKHz: 300, stepHz: 300e3 },              // 1GHz超の区間の RBW（オフ時は PRESETS の値）
    near: { halfSpanHz: 1e6, rbwKHz: 10, points: 401 },      // 搬送波付近の別掃引 fc±halfSpan（2.5BN 以内は除外）
    harm: { halfSpanHz: 200e3, rbwKHz: 10, points: 101 },    // 高調波 n×fc ±halfSpan の測り直し（n=2 から範囲上限まで）
    defaults: { rbw300: true, near: true, harm: false, known: true, screen: true, segmented: false }  // チェックボックスの初期値．known は v0.5.2．screen は v0.5.7．帯域内除外は v0.5.8 で削除．帯域外を測る帯域の初期値は CONFIG.oobBands（v0.5.33）
  },
  commands: {                  // {xxx} は置換される
    version: 'version',
    rbw: 'rbw {kHz}',
    attenuate: 'attenuate {value}',
    scan: 'scan {start} {stop} {points} {outmask}',
    sweepStart: 'sweep start {hz}',
    sweepStop: 'sweep stop {hz}',
    resume: 'resume',
    capture: 'capture',
    // 画面方式（tinySA FW v1.4-354 = コミット d17726a のソースで確認：main.c sweep 2202行・waitscan 595行・data 943行・frequencies 2559行・marker 2429行）
    screenSweep: 'sweep {start} {stop} {points}',
    waitscan: 'waitscan 1',
    frequencies: 'frequencies',
    data: 'data 2',
    markerOff: 'marker off',
    markerSet: 'marker {n} {hz}',
    markerRead: 'marker {n}',
    markerPeak: 'marker 1 peak',
    // FW main.c 2486〜2498行で確認．delta 1 = マーカー1との差（dBc）表示，delta off = 絶対値表示
    markerDelta: 'marker {n} delta 1',
    markerAbs: 'marker {n} delta off',
    // 本体のスプリアス除去（FW sa_cmd.c 233行 spur off|on|auto）
    spur: 'spur {mode}',
    // 画面に補正後の値を表示（FW sa_cmd.c 474行 ext_gain，main.c 2343行 trace reflevel/scale）
    extGain: 'ext_gain {db}',
    refLevel: 'trace reflevel {v}',
    scale: 'trace scale {v}'
  },
  // 画面・成績書は「フィルタ」と呼ぶ．CSV の列名 lpf とファイル名の _LPF / _noLPF は互換のため残し，その意味を CSV に書く
  lpfNote: 'lpf（列名）とファイル名の _LPF / _noLPF は，LPF に限らずフィルタ全般（LPF / BPF / BSF / HPF / 複合）の装着の有無を表します（v0.5.37 までの名前を互換のため残しています）',
  // 帯域外は無変調．スプリアス領域だけマイク入力に変調信号を送る．
  //   帯域外は無変調のまま（送信の確認・搬送波の基準も音を出す前に測る）．出力先は AIOC を推奨（選択可）
  modulation: {
    enabledDefault: true,      // スプリアス領域の変調の初期値
    toneHz: 1000,
    gainDefault: 0.3,          // 音量（0〜1）の初期値
    testS: 3,                  // 「変調音テスト」で鳴らす秒数
    storageKey: 'jard_spur_mod',   // 変調の設定
    aiocMatch: /AIOC|All.?In.?One/i   // 出力先の一覧で AIOC を探す（見つかれば初期の選択にする）
  },
  // ボタンの横に出す所要時間の目安（大まか）．実機で測り直したら，ここを直してください
  //   測定：送信している時間（帯域外 RBW 0.2kHz・拡大画面を含む見込み．実機では未確認）．この後に休止 30 秒
  //   ベースライン：3 回掃引（キャプチャなし）．送信なしでは掃引が短くなることがあるため，これより短く済む可能性あり
  //   掃引時間テスト：フル（全区間を 1 回ずつ）
  timeHints: {
    measure: { '144MHz': '送信 約1分半', '430MHz': '送信 約2分半' },
    baseline: { '144MHz': '約5分', '430MHz': '約7分' },
    sweepTest: '目安（フル）：144MHz帯 約1分半，430MHz帯 約2分半'
  },
  report: {
    jpegQuality: 0.92,   // 成績書 PDF（A4 縦 1 ページの画像．文字は選択できない）
    docx: true,          // 同じ内容の Word（.docx）も作る（外部ライブラリなし．文字を直せる．ページの区切りは Word が決める）
    docxFont: '游ゴシック',   // Word の字体（入っていない PC では Word が別の字体に置き換える）
    // ケーブル損失の欄が 0 のときの表記（RG316 10cm＋20cm，損失は無視できると判断）
    oobOmitText: '省略',       // 成績書を作るときに外した帯域の帯域外の表記（測定データは測定 CSV に残る）
    cableOmittedText: 'tinySA の測定経路では電力計・ケーブルの損失を 0 dB として計算しました．',
    cableOmittedTextNoMeter: 'tinySA のケーブル損失は 0 dB として計算しました．',   // 電力計を使わなかったときの文
    meterUsedStorageKey: 'jard_spur_meter_used',   // 「通過形電力計を使用した」の状態の保存キー
    operatorStorageKey: 'jard_spur_operator',   // 測定者の名前の保存キー
    // 見なし合格の点があるとき成績書に載せる 1 文（点数・周波数の内訳は載せず，測定 CSV の point_status とアプリ画面に残す）
    excludedMaxList: 3,        // 成績書の「除外・判定不可とした点」に 1 行あたり載せる点の数（残りは点数と範囲）
    deemedNote: '測定器内部で発生する信号やWi-Fiなどの外来信号は，送信なしの測定や減衰器の設定を変えた比較により，評価から除外しています．'
    ,modulationNotes: [   // スプリアス領域を変調した測定があるときに注記に載せる（v0.6.6 から 1 行）
      'スプリアス領域は，成績書の変調欄に記載した音声信号で変調して測定しています（帯域外は無変調）．'
    ]
    ,modeNote: '測定対象は FM（F3E）です．他の電波型式での測定結果は含みません．'
    ,markerNote: '帯域外の画面のマーカー1は搬送波のピーク，2・3は判定範囲の内側の境目の目安，4は判定範囲で最も高い点です（判定は全点で行っています）．'
    ,methodNote: '各領域の判定対象点を表の限度値と比較し，最大値を記載しました．除外点と判定できなかった範囲は注記と測定 CSV を参照してください．'   // 成績書の注記に 1 回だけ載せる判定方法の説明
  },
  // 機材の設定ファイルは Start.cmd と同じフォルダに置く．
  // 無いときは下のひな形で作る．画面で編集して保存できる．成績書の測定条件（機材）に，値のある項目だけ載せる
  equipment: {
    fileName: 'equipment.ini',
    template: [   // フィルタの欄・選択肢の前のコメント・基本の接続．行の途中の ; はコメントにならない（値の一部になる）
      '; 測定に使う機材（UTF-8）．[セクション名] が機材の役割，名称=… などの行が内容です．',
      '; 値が空の項目は成績書に載せません．行頭が ; または # の行はコメントです．',
      '; 説明は行の先頭に ; を付けて別の行に書いてください（値の後ろに書くと，成績書にそのまま載ります）．',
      '; 基本の接続：無線機 →（フィルタ）→（通過形電力計）→ 外付けアッテネータ → tinySA',
      '; （）は必要な場合・使う場合のみ．フィルタはフィルタなしで基準を超えたときだけ，無線機の直後に付けます．',
      '',
      '[電力計]',
      '名称=SW-33PLUS',
      '; 接続位置の例：無線機と外付けATTの間（フィルタなし） / フィルタと外付けATTの間（フィルタあり）',
      '接続位置=無線機と外付けATTの間',
      '備考=',
      '',
      '[外付けアッテネータ]',
      '名称=',
      '; 定格の例：40dB 100W',
      '定格=',
      '備考=',
      '',
      '[同軸ケーブル]',
      '名称=短ケーブル2本',   // 長さは書かない
      '備考=',
      '',
      '[フィルタ（144MHz帯）]',   // 成績書の測定がフィルタなしの帯域の欄は載せない（equipSkipFor）
      '; 種類：LPF / BPF / BSF / HPF / 複合 のどれか（例：BSF（2倍波））',
      '種類=',
      '名称=',
      '; 接続位置の例：無線機の直後',
      '接続位置=',
      '備考=',
      '',
      '[フィルタ（430MHz帯）]',
      '; 種類：LPF / BPF / BSF / HPF / 複合 のどれか',
      '種類=',
      '名称=',
      '; 接続位置の例：無線機の直後',
      '接続位置=',
      '備考=',
      ''
    ].join('\r\n')
  },
  // 画面に補正後の値（外付けATT＋ケーブル損失を足した値）を表示する．
  // 本体に ext_gain −(外付けATT＋ケーブル損失) を送る．FW のソース（sa_core.c 3834行）では scan・data の値も補正後になるため，
  // アプリは受け取った値に ext_gain を足して入力端子の値に戻してから使う（二重に補正しない）．実際に値が変わったかは，
  // 送信前に check の範囲の雑音を ext_gain 0 と設定値で測り比べて確かめ，想定どおりでなければ ext_gain を 0 に戻して従来どおり測る．
  extGain: {
    enabled: true,
    check: { startHz: 200e6, stopHz: 210e6, points: 21, rbwKHz: 100 },   // 確認に使う範囲（送信前・雑音だけ）
    tolDb: 3,                  // 雑音の中央値の変化が −ext_gain ±この値なら「値も補正後」と判断
    refLevel: true,            // 画面の基準レベルを固定（自動のままだと補正後の値が画面からはみ出すおそれ）．値 = 10dB 単位で「空中線電力 + 3dB」以上
    scaleDb: 10                // 1 目盛 [dB]
  },
  // 本体のスプリアス除去．ZS407 の fc−625kHz は測定器起因と確認（2026-12-15 実機：搬送波の約1/3 の幅，ATT で dBc が変わる，spur on で消える）．
  // spur on は掃引時間が約2倍（FW sa_core.c 868行）なので，搬送波付近の画面（とその点のピンポイント再スキャン）だけ on．144MHz帯では auto は off と同じ動作（実機・FW sa_core.c 487行）
  spurRemoval: {
    default: 'auto',           // 上記以外の画面・掃引（本体の初期状態 Spur: AUTO に合わせる）
    near: 'on'                 // 搬送波付近（fc±1MHz）の画面・掃引
  },
  // 帯域外を測るバンド．v0.5.33：画面の選択「帯域外を測る帯域」（144MHz帯だけ／430MHz帯だけ／両方）の初期値
  oobBands: ['144MHz', '430MHz'],   // 初期値を「両方」に
  // 画面方式．画面の掃引（最大 450 点）を waitscan で 1 回最後まで行い，その画面のデータ（data 2）で判定し，同じ画面を capture する．
  // capture・sweep・rbw などのコマンドは走っている掃引を中断し，画面は掃引が最後まで終わったときだけ描き直される（FW main.c 3304行・368行付近）ため，waitscan で完了を待つ．
  // fc や高調波（n×fc）がちょうど点に乗るように，点の間隔を「fc ÷ 整数」にする（FW の点の周波数は span/(点数−1) の端数を 1Hz 以内で配分：main.c 1937行）
  screen: {
    points: 450,               // ZS407 系の最大点数（FW nanovna.h POINTS_COUNT）
    waitscanTimeoutMs: 180000, // waitscan 1 回の最大待ち時間（実測：30M〜3GHz RBW300k 送信中 17.4s）
    markerSettleMs: 500,       // マーカー設定から capture までの待ち（描き直し待ち．推測値）
    maxMarkers: 8,             // ZS407 系のマーカー数（FW nanovna.h MARKER_COUNT）
    retries: 1,                // データ（450 点）が揃わないときの取り直し回数
    oobMarkersBn: [0, -0.5, 0.5],   // 帯域外の画面のマーカー位置（fc からの BN の倍数）：fc と fc±BN/2．この位置は点に乗せる
    nearWiden: 1.01,           // 搬送波付近の画面を少し広げる倍率（広い画面の除外範囲 fc±halfSpan とのすき間をなくすため）
    harmonicMarkers: true,     // fc を含むスプリアスの画面で，fc と高調波（n×fc）を点に乗せてマーカーを置く
    // スプリアス領域を全域 1 画面で掃引・判定（RBW 100kHz）．
    // チェック「区間ごとの画面（表6の RBW）」がオンのときは PRESETS の区間ごとの画面（v0.5.8 まで）
    fullRange: { rbwKHz: 100, '144MHz': { startHz: 100e3, stopHz: 1.5e9 }, '430MHz': { startHz: 30e6, stopHz: 3e9 } },
    submitScreens: { oob: 'oob', spur1: 'spur', zoom: 'zoom' },   // 提出用に _submit_<名前>.png でも保存する画面（全域 1 画面のときの spur1）．v0.5.34：拡大画面 zoom
    // スプリアスの拡大画面．全域 1 画面のあと，同じ送信の中で，成績書の代表点（判定した点の最大．搬送波付近の画面は除く）を中心に
    // SPAN spanHz・全域の画面と同じ RBW・450 点で掃引・撮影し，その点も判定に入れる．全域 1 画面のときだけ（区間ごとの画面では撮らない）
    zoom: { enabled: true, spanHz: 20e6 },
    oobWorstMarker: true,      // 帯域外の画面に，判定範囲（BN/2〜2.5BN）で最も高い点のマーカーを足す．マーカー1は fc の代わりに搬送波のピークの点
    captureRetries: 1          // capture のデータ長が合わないときの取り直し回数（実機で 51 バイト不足の事例あり）
  },
  capture: {
    width: 480, height: 320,   // Ultra系の画面サイズ（実機で 307200B を確認）
    byteOrder: 'BE',           // RGB565 のバイト順（実機キャプチャで BE が正しい色と確認）
    settleMs: 5000,            // 画面掃引を待つ時間（30M〜3GHz の画面掃引が約 4.0s だったため 5s．実機画面の Scan 表示より）
    carrier: { halfSpanHz: 1e6, rbwKHz: 10 }  // 2枚目のキャプチャ：搬送波付近 fc±halfSpan
  },
  safety: {
    absMaxInputDbm: 6,         // ZS407 絶対最大入力（メーカー販売ページ記載値）
    recommendedMaxInputDbm: 0, // 推奨最大入力（同上，内部ATT自動時）．v0.5.1 から内蔵ATT固定のため判定には使わない
    inputWarnDbm: 3,           // 入力端子のレベルがこれを超えたら注意（絶対最大 6dBm − 余裕 3dB．搬送波は測定ごとに約 2dB ばらついたため）
    maxPowerW: 50              // 本アプリで扱う最大出力．v0.8.2：10 → 50（判定値の表 LIMITS の上限．10W を超える無線機は外付けATT を 50/60dB に）
  },
  tinysaUsbFilters: [          // 接続時のポート選択に出す tinySA の USB ID
    { usbVendorId: 0x0483, usbProductId: 0x5740 },  // ZS407 FW v1.4-236・ZS405 FW v1.4-224 で確認
    { usbVendorId: 0x1781, usbProductId: 0x0A44 }   // ZS405 FW v1.4-354 で確認（2026-12-14）
  ],
  scanRetry: 1,                // 点数不足時の再掃引回数
  scanRepair: { passes: 2, minPoints: 11 }, // 再掃引後も欠けた点だけを取り直す回数と，取り直し1回の最小点数
  baseline: {
    marginDb: 3,               // 超過点がベースライン＋この値以内なら「判定不可」（暫定値）
    sweeps: 3,                 // ベースラインを掃引する回数（各点の最大値を使う）
    maxAgeDays: 7,             // これより古いベースラインは「取り直し推奨」と表示（日による変化は未確認）
    neighborPts: 2,            // さらに前後この点数の最大値をとる（上側の包絡線）
    floorRule: true,           // 包絡線（補正後）が基準値以上の点は「判定不可（測定器の下限が基準値以上）」
    floorLowersJudgement: false  // その点（unk_floor）は点の判定だけ判定不可にし，総合判定は下げない．総合判定に範囲を注記
  },
  tx: {
    maxTxS: 170,               // 連続送信の上限．超えたら PTT OFF・測定中止（自動PTT時）．v0.5.13：90 → 170（430MHz帯の全域 1 画面の掃引が 111.7 秒のため．無線機の TOT 180 秒より手前）
    restS: 30,                 // 送信後の休止時間
    settleMs: 1500             // PTT ON から掃引開始までの待ち
  },
  aioc: { vendorId: 0x1209, baudDefault: 38400, baudRfDm32: 115200 },
  // 既知の測定器起因の信号．測定器が device のとき，fc+offsetHz ±halfWidthHz で基準を超えた点を pass_deemed（見なし合格）にする
  // annotation は個々の測定データに付ける短い参照（{dbc} は測定値に置き換え）．詳しい根拠は EQUIPMENT_NOTE.pdf（測定装置全般の説明）．
  knownArtifacts: [
    {
      id: 'ZS407_fc-940kHz', device: 'ZS407', offsetHz: -940e3, halfWidthHz: 20e3,
      annotation: 'fc−940kHz 付近の信号（{dbc}dBc）は既知の測定器起因の信号（ZS407）として見なし合格．詳細は測定装置の説明（EQUIPMENT_NOTE.pdf）を参照．'
    },
    // fc−625kHz．144MHz帯の試験（2026-12-15）で ZS407 起因と確認（幅が RBW の約 1/3，内蔵ATT で dBc が変わる，spur on で消える）．
    // 435MHz では spur on でも消えなかった（2026-12-15 20:00 実測，幅は RBW 10kHz に対し約 2〜3kHz）．144MHz帯と同じ扱いとする
    {
      id: 'ZS407_fc-625kHz', device: 'ZS407', offsetHz: -625e3, halfWidthHz: 20e3,
      annotation: 'fc−625kHz 付近の信号（{dbc}dBc）は既知の測定器起因の信号（ZS407）として見なし合格．詳細は測定装置の説明（EQUIPMENT_NOTE.pdf）を参照．'
    }
  ],
  // 外来電波の帯域．この範囲で基準を超えた点は pass_ambient（見なし合格）．2.4GHz帯は Wi-Fi と判定
  // 2400〜2497MHz は日本の 2.4GHz帯 Wi-Fi（14ch を含む）．430MHz帯の 5 倍（2150〜2200MHz）・6 倍（2580〜2640MHz）とは重ならない
  ambientBands: [
    { id: 'WiFi_2.4GHz', startHz: 2400e6, stopHz: 2497e6, label: '2.4GHz帯 Wi-Fi' }
  ],
  // 単点のピンポイント再スキャン（送信中）．超過した点のうち両隣より minDb 以上高い点を，その周り ±RBW を RBW/10 間隔（21 点）で測り直す
  pinpoint: {
    enabled: true, minDb: 0, maxPoints: 20, points: 21,   // 超過した点すべてが対象（minDb 0 ＝両隣との差の条件なし），上限 20 点
    wideMinHz: 1e6,            // ベースラインが無いとき，広い掃引でこれ未満の超過は測り直さない（測定器の低域の盛り上がりで上限を使い切らないため）
    realDropDb: 6              // 細かい掃引のピークから ±RBW/2 の点（両側とも）が，この値以内の落ち方なら RBW の幅の山＝実在の信号とみなす（実在の信号は約 3dB）
  },
  carrierCheck: {               // 送信の確認（本測定の前と，PTT を離す前）
    halfSpanHz: 100e3, rbwKHz: 10, points: 41,
    minBelowPowerDb: 20,       // 補正後の搬送波が「入力した電力（dBm）− この値」未満なら送信なしとみなす
    seenAboveMedianDb: 20,     // 送信確認で，最大の点が掃引の中央値よりこれ以上高ければ「搬送波は見えるが低い」とみなす（フィルタ外し忘れの警告の文）
    tries: 5, intervalMs: 1000 // 本測定前の試行回数と間隔（PTT を離す前・ピンポイント再スキャンの前は 1 回）．v0.5.28：3 → 5
  },
  debuglink: { pttMaxMs: 10000, pttRenewMs: 3000, replyTimeoutMs: 1500, micGainDuring: 0 },  // micGainDuring：測定中のマイクゲイン（RADIO op 24 id 29，0〜10，RAM のみ）
  bk: { freqHz: 800, wpm: 20, repeat: 1, gain: 0.3 },   // BK は 1 回
  analysis: {
    noiseMarginDb: 6,          // ノイズフロアと基準値の差がこれ未満なら警告（アプリ独自の目安）
    nearCarrierWarnHz: 1e6,    // スプリアスピークがこの範囲内なら「搬送波の裾の可能性」と表示（目安）
    wideExcludeRbwMult: 2,     // 搬送波付近の別掃引がオフのとき，広い掃引は fc±(2.5BN＋この倍数×RBW) を判定から外す
    narrowSpikeDb: 10,         // 点の間隔が RBW/2 以下の掃引で，超過点の両隣がこの値以上低い → unk_narrow（RBW より細い単点，測定器起因の可能性）
    topPeaks: 10,
    // 帯域外の dBc は，帯域外の画面（同じ RBW・同じ掃引）の搬送波を基準にする．false なら従来どおり（スプリアスと同じ基準）
    oobRefSameScreen: true,
    oobRefDiffWarnDb: 1,       // 帯域外の基準とスプリアスの基準の差がこれを超えたら注意（RBW によるレベル差・点の位置の確認用）
    // スプリアス領域は，提出する全域画面（spur1）のデータと，同じ画面の搬送波だけで判定する（
    // 不正確でも，提出画像と判定を一致させる）．搬送波付近 fc±1MHz の画面・拡大画面・高調波の測り直しは判定と表の値に使わない（参考として CSV に残す）．
    // false なら v0.7.1 までと同じ（搬送波は細かい画面の最大，搬送波付近・拡大画面も判定）
    spurWideOnly: true
  }
};

const DEVICE_PROFILES = {
  ZS407: { label: 'tinySA Ultra+ ZS407', match: /ZS407/, maxHz: 7.3e9, note: '上限はメーカー販売ページ記載値' },
  ZS406: { label: 'tinySA Ultra+ ZS406', match: /ZS406/, maxHz: 5.4e9, note: '上限は販売店ページの値（推測）' },
  ZS405: { label: 'tinySA Ultra ZS405',  match: /ZS405/, maxHz: 5.3e9, note: '上限は販売店ページの値（推測）' }
};

// 保存フォルダ．新しく保存するのは DATA_DIR．v0.8.0 までの DATA_DIR_OLD も読む（成績書・ベースライン）
const DATA_DIR = 'Spurious_Measurements', DATA_DIR_OLD = 'JARD_Measurements';

const DATA_DIRS = [DATA_DIR, DATA_DIR_OLD];

function unitDir(unit) {
  return [DATA_DIR, safeName(unit.model), safeName(unit.sn)];
}

// 測定条件プリセット（JARD資料の要約から．未確認の項目は unverified に列挙）
const PRESETS = {
  '144MHz': {
    label: '144MHz帯',
    fcDefaultMHz: 145.000,
    bandMinMHz: 144.0, bandMaxMHz: 146.0,
    bnHz: 40000,                       // 必要周波数帯幅 F3E（二次資料記載）
    oob: { rbwKHz: 0.2, spanHz: 200000, points: 401 },   // RBW 1kHz → 0.2kHz（ZS407 の最小）
    spur: {
      ranges: [
        { startHz: 100e3, stopHz: 150e3, rbwKHz: 1,   stepHz: 1e3 },    // JARD表6：9k〜150kHz RBW 1kHz
        { startHz: 150e3, stopHz: 30e6,  rbwKHz: 10,  stepHz: 10e3 },   // JARD表6：150kHz〜30MHz RBW 10kHz
        { startHz: 30e6,  stopHz: 1e9,   rbwKHz: 100, stepHz: 100e3 },  // JARD表6：30MHz〜1GHz RBW 100kHz
        { startHz: 1e9,   stopHz: 1.5e9, rbwKHz: 850, stepHz: 850e3 }   // JARD表6は1MHz．ZS407最大850kHz
      ],
      excludeHalfWidthHz: 100000       // 2.5 × BN（fc±2.5BN を除外）
    },
    capture: { startHz: 100e3, stopHz: 1.5e9 },
    preCommands: [],                   // 掃引前に送る追加コマンド（例：ultra 関連．必要時に追記）
    unverified: [
      '9 kHz 以上 100 kHz 未満は測定範囲外です',
      '1 GHz 超の区間別 RBW は設定により 300 kHz または 850 kHz（JARD 表 6 は 1 MHz）',
      '帯域外 RBW は 200 Hz（JARD の設定例は 100 Hz）'
    ]
  },
  '430MHz': {
    label: '430MHz帯',
    fcDefaultMHz: 435.000,
    bandMinMHz: 430.0, bandMaxMHz: 440.0,
    bnHz: 30000,                       // JARD資料 430MHz F3E SPAN 150kHz からの値
    oob: { rbwKHz: 0.2, spanHz: 150000, points: 301 },   // RBW 1kHz → 0.2kHz
    spur: {
      ranges: [
        { startHz: 30e6, stopHz: 1e9, rbwKHz: 100, stepHz: 100e3 },  // JARD表6：30MHz〜1GHz RBW 100kHz
        { startHz: 1e9,  stopHz: 3e9, rbwKHz: 850, stepHz: 850e3 }   // JARD表6は1MHz．ZS407最大850kHz
      ],
      excludeHalfWidthHz: 75000        // 2.5 × BN
    },
    capture: { startHz: 30e6, stopHz: 3e9 },
    preCommands: [],
    unverified: [
      '1 GHz 超の区間別 RBW は設定により 300 kHz または 850 kHz（JARD 表 6 は 1 MHz）',
      '帯域外 RBW は 200 Hz（JARD の設定例は 100 Hz）'
    ]
  }
};

// 基準値（無線設備規則 別表第三号の二次資料．144MHz帯・430MHz帯（注10）とも同値）
// mode: 'abs' 絶対値以下 / 'dbc' 搬送波比以下 / 'or' どちらか満たせば可 / 'and' 両方必要
const LIMITS = [
  {
    name: '1W以下', maxW: 1,
    oob:  { mode: 'abs', absDbm: -10,      text: '100μW以下', short: '100μW以下' },
    spur: { mode: 'abs', absDbm: -13.0103, text: '50μW以下', short: '50μW以下' }
  },
  {
    name: '1W超50W以下', maxW: 50,
    // 1W超50W以下の規格限度値
    oob:  { mode: 'and', absDbm: 0, dbc: -60, text: '1mW（0dBm）以下かつ搬送波より60dB低い値', short: '0dBm以下かつ-60dBc以下' },
    spur: { mode: 'dbc', dbc: -60, text: '搬送波より60dB低い値', short: '-60dBc以下' }
  }
];

/* =====================================================================
 * 共通関数
 * ===================================================================== */
const $ = (id) => document.getElementById(id);

const MOCK = new URLSearchParams(location.search).get('mock') === '1';

function pad(n, w = 2) { return String(n).padStart(w, '0'); }

function stampYYMMDDHHMM(d) {
  return pad(d.getFullYear() % 100) + pad(d.getMonth() + 1) + pad(d.getDate()) + pad(d.getHours()) + pad(d.getMinutes());
}

function isoLocal(d) {
  const off = -d.getTimezoneOffset();
  const s = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${s}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

function fill(template, vars) { return template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k])); }

function safeName(s) { return String(s).trim().replace(/[\\/:*?"<>|\s]+/g, '_'); }

function log(msg) {
  const t = new Date();
  const line = `[${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}] ${msg}`;
  const ta = $('log');
  ta.value += line + '\n';
  ta.scrollTop = ta.scrollHeight;
  console.log(line);
}

/* =====================================================================
 * 解析
 * ===================================================================== */
// 区間の点数（stopHz まで覆うよう切り上げ．最終点は stopHz を最大 stepHz 未満だけ超えることがある）
function rangePoints(r) { return Math.ceil((r.stopHz - r.startHz) / r.stepHz - 1e-9) + 1; }

function limitClass(powerW) { return LIMITS.find((c) => powerW <= c.maxW) || null; }

/* =====================================================================
 * 保存（Python）
 * ===================================================================== */
function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function csvRow(arr) { return arr.map(csvCell).join(','); }

/* =====================================================================
 * 掃引（測定・ベースライン共通）
 * ===================================================================== */
// チェックボックスの方式を反映した測定条件（PRESETS は変更しない）
function effectivePreset(band, opts, fcHz) {
  const base = PRESETS[band];
  const p = { ...base, spur: { ...base.spur, ranges: base.spur.ranges.map((r) => ({ ...r })) }, unverified: base.unverified.slice() };
  p.opts = { rbw300: !!opts.rbw300, near: !!opts.near, harm: !!opts.harm, known: !!opts.known, screen: !!opts.screen, segmented: !!opts.segmented, oobBands: Array.isArray(opts.oobBands) ? opts.oobBands.slice() : null };
  // 画面方式では搬送波付近の画面を必ず撮り（写真と搬送波の基準），高調波の測り直しはしない（高調波は点に乗せてマーカーを置く）
  p.screen = p.opts.screen;
  if (p.screen) { p.opts.near = true; p.opts.harm = false; }
  // 帯域外は 144MHz帯だけ測る．v0.5.33：画面で選んだ帯域（oobBands）だけ測る．古い呼び出し（oob430）は従来どおり
  p.oobOn = p.opts.oobBands ? p.opts.oobBands.includes(band) : (CONFIG.oobBands.includes(band) || !!opts.oob430);
  p.rsp = p.oobOn && !!opts.rsp;
  if (p.rsp) {
    p.oobOn = false; // tinySA の掃引・ベースラインから帯域外を外す
    p.unverified = p.unverified.filter(t => !t.startsWith('帯域外 RBW'));
  }
  if (!p.oobOn) p.opts.near = true;   // 搬送波の基準を得るため
  if (p.opts.rbw300) {
    for (const r of p.spur.ranges) if (r.startHz >= 1e9) { r.rbwKHz = CONFIG.options.rbwAbove1G.rbwKHz; r.stepHz = CONFIG.options.rbwAbove1G.stepHz; }
  }
  // 画面方式で「区間ごとの画面」がオフなら，スプリアス領域を全域 1 画面（RBW 100kHz）にする
  p.fullRange = p.screen && !p.opts.segmented;
  if (p.fullRange) {
    const fr = CONFIG.screen.fullRange, rg = fr[band];
    p.spur = { ...p.spur, ranges: [{ startHz: rg.startHz, stopHz: rg.stopHz, rbwKHz: fr.rbwKHz, stepHz: (rg.stopHz - rg.startHz) / (CONFIG.screen.points - 1) }] };
    p.unverified.push(`スプリアス領域は全域 ${fmtHz(rg.startHz)}〜${fmtHz(rg.stopHz)} を RBW ${fr.rbwKHz}kHz の 1 画面（表6の区分とは異なる）`);
  }
  p.near = p.opts.near ? { ...CONFIG.options.near } : null;
  p.harm = null;
  if (p.opts.harm) {
    const h = CONFIG.options.harm;
    const maxStop = Math.max(...p.spur.ranges.map((r) => r.startHz + (rangePoints(r) - 1) * r.stepHz));
    const ns = [];
    for (let n = 2; n * fcHz + h.halfSpanHz <= maxStop; n++) ns.push(n);
    p.harm = { ...h, ns };
  }
  if (p.screen) p.unverified.push('画面方式では最大 450 点を判定します．測定点の間にある信号は見落とすことがあります');
  // 全域 1 画面（RBW 100kHz 一つ）のときは区間の途中で RBW を変えないため，高調波の測り直しをしたときだけ出す
  if ((!p.fullRange && (p.opts.rbw300 || p.opts.near)) || p.opts.harm) p.unverified.push('区間内で RBW を変えた測定結果の扱いは提出先に確認してください');
  return p;
}

function optText(p) {
  const o = CONFIG.options;
  return {
    rbw: p.opts.rbw300 ? `1GHz超 RBW ${o.rbwAbove1G.rbwKHz}kHz` : '1GHz超 RBW は PRESETS のまま',
    near: p.near ? `ON fc±${p.near.halfSpanHz}Hz RBW ${p.near.rbwKHz}kHz ${p.screen ? CONFIG.screen.points : p.near.points}点（|f−fc|≦2.5BN は除外．広い掃引は fc±${p.near.halfSpanHz}Hz を判定から外す）` : 'OFF',
    harm: p.harm ? `ON n=${p.harm.ns.join(',')} ±${p.harm.halfSpanHz}Hz RBW ${p.harm.rbwKHz}kHz ${p.harm.points}点` : 'OFF',
    spurLayout: p._csvLayout || (p.fullRange ? `全域 1 画面 ${fmtHz(p.spur.ranges[0].startHz)}〜${fmtHz(p.spur.ranges[0].stopHz)} RBW ${p.spur.ranges[0].rbwKHz}kHz ${CONFIG.screen.points}点` : (p.screen ? '区間ごとの画面（表6の RBW）' : '区間ごとの細かい掃引（表6の RBW）')),
    spur: `本体のスプリアス除去 搬送波付近 spur ${CONFIG.spurRemoval.near}，その他 spur ${CONFIG.spurRemoval.default}（fc−625kHz は ZS407 起因と確認：2026-12-15）`,
    screen: p.screen ? `ON 画面方式（各画面 ${CONFIG.screen.points}点を waitscan で1回掃引し，その画面のデータで判定．fc・高調波は点に乗せてマーカー）` : 'OFF（従来の scan による細かい掃引）',
    oob: p.rsp ? 'ON（SDR）' : p.oobOn ? 'ON' : 'OFF（この帯域は帯域外を測らない）',   // 帯域を選べるようにしたため文を一般化
    known: p.opts.known ? `ON ${CONFIG.knownArtifacts.map((k) => `${k.id}（${k.device} fc${k.offsetHz >= 0 ? '+' : '−'}${Math.abs(k.offsetHz) / 1e3}kHz ±${k.halfWidthHz / 1e3}kHz）`).join(' ')}` : 'OFF'
  };
}

function fmtHz(f) { return f >= 1e9 ? `${+(f / 1e9).toFixed(3)}GHz` : (f >= 1e6 ? `${+(f / 1e6).toFixed(3)}MHz` : `${+(f / 1e3).toFixed(3)}kHz`); }

// 測定器の下限で判定不可にした範囲の注記（総合判定には入れない）
function floorNote(a) {
  if (CONFIG.baseline.floorLowersJudgement || !a.floorRanges || !a.floorRanges.length) return '';
  return '（' + a.floorRanges.map((x) => `${fmtHz(x.min)}〜${fmtHz(x.max)}`).join('，') + ' は測定器の下限のため判定不可）';
}

function escHtml(t) { return String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])); }

/* =====================================================================
 * v0.5.9：成績書・1 ページ PDF
 * ===================================================================== */
// [csv の列名, reportRow のキー, 表示名]
const REPORT_COLS = [
  ['band', 'band', '帯域'], ['fc_MHz', 'fcMHz', '周波数(MHz)'], ['modulation', 'mod', '電波型式'], ['power_W', 'powerW', '空中線電力(W)'], ['lpf', 'lpf', 'フィルタ'],
  ['carrier_dBm', 'carrierDbm', '搬送波(dBm)'],
  ['oob_freq_MHz', 'oobFreq', '帯域外 測定周波数(MHz)'], ['oob_level_dBm', 'oobDbm', '帯域外 実測値(dBm)'], ['oob_dBc', 'oobDbc', '帯域外 減衰値(dBc)'], ['oob_limit', 'oobLimit', '帯域外 規格限度値'], ['oob_judgement', 'oobJ', '帯域外 判定'],
  ['spur_freq_MHz', 'spurFreq', 'スプリアス 測定周波数(MHz)'], ['spur_level_dBm', 'spurDbm', 'スプリアス 実測値(dBm)'], ['spur_dBc', 'spurDbc', 'スプリアス 減衰値(dBc)'], ['spur_limit', 'spurLimit', 'スプリアス 規格限度値'], ['spur_judgement', 'spurJ', 'スプリアス 判定'],
  ['note', 'note', '備考'], ['measured_at', 'measuredAt', '測定日時']
];

function reportJudge(a, ok, skipped) {
  if (a.invalid) return '測定無効';
  if (skipped && a.oobOmitted) return CONFIG.report.oobOmitText;
  if (skipped) return '—';
  return ok === null ? '判定不可' : (ok ? '適合' : '不適合');
}

function sdrName(rsp) {
  return rsp.meta.source.split(' ').pop();
}

function rspLabel(rsp, ref) {
  if (rsp.meta?.cal_source === 'API_gain') return 'API の利得から推定（参考値）';
  if (rsp.meta?.cal_source) return rsp.meta.delta_source === 'api' ? '30 MHz CAL OUT 基準・利得差は API 推定（参考値）' : '30 MHz CAL OUT 基準・利得差は実測';
  return ref ? 'tinySA の搬送波を基準に換算' : '相対値のみ';
}

function modulationText(m) {
  if (!m.mod?.on) return '無変調';
  const signal = m.mod.source === 'g227' ? 'G.227 疑似音声' : `${m.mod.toneHz / 1000} kHz 正弦波`;
  return `帯域外は無変調，スプリアス領域は ${signal}${m.mod.coupling ? '（' + m.mod.coupling + '）' : ''}`;
}

function reportRow(m, a) {
  const p = m.preset || PRESETS[m.band];
  const oobMeas = !a.oobSkipped;
  const deemed = [...(a.oob || []), ...(a.spur || []), ...(a.near || []), ...(a.harm || []), ...(a.zoom || [])].filter((r) => typeof r.st === 'string' && r.st.startsWith('pass_')).length;
  const notes = [];
  if (oobMeas && m.rsp) notes.push(`帯域外 ${sdrName(m.rsp)} ${m.rsp.meta.captured_at.slice(0, 10)}（${rspLabel(m.rsp, a.carrierOob)}）`);
  if (m.mod?.on) notes.push(`変調信号：${m.mod.source === 'g227' ? 'ITU-T G.227 疑似音声' : `${m.mod.toneHz / 1000} kHz 正弦波`}`);
  if (!a.invalid && floorNote(a)) notes.push(floorNote(a).replace(/^（|）$/g, '') + '（総合判定には含めない）');
  // 見なし合格の点数は成績書に載せない（CONFIG.report.deemedNote の 1 文に置き換え．成績書を作るときに 1 回だけ載せる）
  const sp = a.reportSpurPeak !== undefined ? a.reportSpurPeak : a.spurPeak;   // 成績書の代表点（搬送波付近 fc±1MHz を除く）
  return {
    deemed,   // 見なし合格の点数（成績書には載せず，1 文の要否の判定に使う）
    band: p.label, fcMHz: (m.fcNominalHz / 1e6).toFixed(3), mod: modulationText(m), modOn: !!(m.mod && m.mod.on) /* v0.6.3 */, powerW: m.powerW, lpf: m.lpf ? 'あり' : 'なし',
    carrierDbm: isFinite(a.carrier.c) ? a.carrier.c.toFixed(1) : '',
    oobFreq: !oobMeas ? (a.oobOmitted ? CONFIG.report.oobOmitText : '測定せず') : (m.rsp ? (m.rsp.peak.f / 1e6).toFixed(6) : a.oobPeak ? (a.oobPeak.f / 1e6).toFixed(4) : ''),   // 成績書で外した帯域は「省略」
    oobDbm: oobMeas && a.oobPeak ? a.oobPeak.c.toFixed(1) : '',
    oobDbc: oobMeas && m.rsp ? a.oobDbc.toFixed(1) : oobMeas && a.oobPeak ? (a.oobPeak.c - (a.carrierOob || a.carrier).c).toFixed(1) : '',   // 帯域外の画面の搬送波が基準
    oobLimit: !oobMeas ? '-' : (a.cls ? (a.cls.oob.short || a.cls.oob.text) : ''),
    oobJ: reportJudge(a, a.oobOk, !oobMeas),
    spurFreq: sp ? (sp.f / 1e6).toFixed(4) : '',
    spurDbm: sp ? sp.c.toFixed(1) : '',
    spurDbc: sp ? (sp.c - a.carrier.c).toFixed(1) : '',
    spurLimit: a.cls ? (a.cls.spur.short || a.cls.spur.text) : '',
    spurJ: reportJudge(a, a.spurOk, false),
    note: notes.join(' / '), measuredAt: isoLocal(m.startedAt)
  };
}

// 成績書に載せる「除外・判定不可とした点」（周波数・減衰値・理由）．CONFIG.report.deemedNote の 1 文の置き換え．
// 帯域・領域・理由ごとに 1 行．点は減衰値の高い順に CONFIG.report.excludedMaxList 点まで，残りは点数と範囲
const EXCLUDE_REASONS = [
  ['pass_ambient', '外来電波（Wi-Fi 等）の帯域のため除外'],
  ['pass_deemed', '測定器内部で発生する既知の信号のため除外'],
  ['pass_norepro', '送信中に測り直すと基準内（再現せず）のため除外'],
  ['unk_floor', '測定器の下限（送信なしの測定）が基準値以上のため判定不可（総合判定に含めない）'],
  ['unk', '送信なしの測定（ベースライン）との差が小さいため判定不可'],
  ['unk_narrow', 'RBW より細い単点のため判定不可']
];

function excludedPointLines(rep) {
  const out = [];
  const nMax = CONFIG.report.excludedMaxList || 3;
  const fM = (f) => (f / 1e6).toFixed(3);
  for (const b of Object.keys(PRESETS)) {
    const r = rep.sel[b];
    if (!r || r.a.invalid) continue;
    const a = r.a;
    const groups = [];
    if (!a.oobSkipped) groups.push(['帯域外', a.oob || [], (a.carrierOob || a.carrier).c]);
    groups.push(['スプリアス', [...(a.spur || []), ...(a.near || []), ...(a.harm || []), ...(a.zoom || [])], a.carrier.c]);
    for (const [region, rows, ref] of groups) {
      for (const [st, why] of EXCLUDE_REASONS) {
        const pts = rows.filter((x) => x.st === st && isFinite(x.c)).sort((x, y) => y.c - x.c);
        if (!pts.length) continue;
        const shown = pts.slice(0, nMax).map((x) => `${fM(x.f)}MHz ${(x.c - ref).toFixed(1)}dBc`).join('，');
        const fs = pts.map((x) => x.f);
        const rest = pts.length > nMax ? `ほか ${pts.length - nMax} 点（全 ${pts.length} 点，${fM(Math.min(...fs))}〜${fM(Math.max(...fs))}MHz）` : '';
        out.push(`${PRESETS[b].label} ${region}・${why}：${shown}${rest ? '，' + rest : ''}`);
      }
    }
  }
  return out;
}

// 成績書に載せる帯域外の選択（選択欄 selOobReport）．外した帯域は，成績書の表示だけ「省略」にする（測定 CSV・データは変えない）
function applyOobOmit(rep) {
  const el = $('selOobReport');
  let keep = el ? el.value : 'all';
  rep.oobReportChoice = keep;
  rep.oobOmitted = [];
  const zc = $('chkZoomReport');
  rep.zoomInReport = !!(zc && zc.checked);   // 拡大画面を成績書に載せるか（初期値オフ．測定・判定は変えない）
  if (keep === 'all') return rep;
  // 自動＝結果の良い方の帯域外を載せる．判定（適合→判定不可→不適合・測定無効），同じなら dBc の低い方，同じなら 144MHz帯
  if (keep === 'auto') {
    const cand = [];
    for (const b of Object.keys(PRESETS)) {
      const r = rep.sel[b];
      if (!r || r.a.oobSkipped) continue;
      const rank = r.a.invalid ? 2 : (r.a.oobOk === null ? 1 : (r.a.oobOk ? 0 : 2));
      const od = isFinite(r.a.oobDbc) ? r.a.oobDbc : (r.a.oobPeak ? r.a.oobPeak.c - (r.a.carrierOob || r.a.carrier).c : NaN);
      cand.push({ b, rank, dbc: isFinite(od) ? od : Infinity });
    }
    if (!cand.length) return rep;
    cand.sort((x, y) => x.rank - y.rank || x.dbc - y.dbc);   // 同じなら並び順（144MHz帯が先）のまま
    keep = cand[0].b;
    rep.oobReportChoice = `auto（${keep}）`;
    if (cand.length > 1) log(`成績書：帯域外は結果の良い方（${PRESETS[keep].label}）を載せます`);
  }
  for (const b of Object.keys(PRESETS)) {
    const r = rep.sel[b];
    if (!r || b === keep || r.a.oobSkipped) continue;
    const orig = r.a.invalid ? '測定無効' : (r.a.oobOk === null ? '判定不可' : (r.a.oobOk ? '適合' : '不適合'));
    const od = isFinite(r.a.oobDbc) ? r.a.oobDbc : (r.a.oobPeak ? r.a.oobPeak.c - (r.a.carrierOob || r.a.carrier).c : NaN);   // spurious_report.html（CSV から読む）は oobDbc を持たないため
    rep.oobOmitted.push({ band: b, origJudgement: orig, origDbc: isFinite(od) ? od : null });
    rep.sel[b] = { ...r, a: { ...r.a, oobSkipped: true, oobOmitted: true, oob: [], oobPeak: null } };
    log(`成績書：${PRESETS[b].label}の帯域外は「${CONFIG.report.oobOmitText}」にします（測定時の判定：${orig}．測定 CSV は変えません）`);
  }
  if (!rep.sel[keep] || rep.sel[keep].a.oobSkipped) log(`注意：成績書に載せる帯域外として選んだ ${PRESETS[keep].label} の帯域外の測定がありません`);
  return rep;
}

async function drawReportPage(rep, createdAt) {
  const W = 1654, H = 2339, M = 90, CW = W - 2 * M;   // A4 縦・約 200dpi
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  const FONT = '"Yu Gothic UI", "Yu Gothic", Meiryo, "Noto Sans CJK JP", sans-serif';
  const txt = (s, x, y, px, o = {}) => {
    ctx.font = `${o.bold ? 'bold ' : ''}${px}px ${FONT}`;
    ctx.fillStyle = o.color || '#000000';
    ctx.textAlign = o.align || 'left';
    ctx.textBaseline = 'middle';
    if (o.maxW) ctx.fillText(String(s), x, y, o.maxW); else ctx.fillText(String(s), x, y);
  };
  const rect = (x, y, w, h, fill) => { if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); } ctx.strokeStyle = '#000000'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h); };
  const bands = Object.keys(PRESETS);
  const first = bands.map((b) => rep.sel[b]).find((x) => x);
  const m0 = first.m;
  const dates = bands.map((b) => rep.sel[b]).filter((x) => x).map((x) => isoLocal(x.m.startedAt).slice(0, 10));

  let y = 110;
  txt('スプリアス発射の強度 測定結果', M, y, 46, { bold: true });
  txt(`作成 ${isoLocal(createdAt).replace('T', ' ').slice(0, 16)}　スプリアス測定支援 v${APP_VERSION}${MOCK ? '　【模擬データ】' : ''}`, W - M, y + 8, 20, { align: 'right', color: '#333333' });
  y += 50; ctx.fillStyle = '#000000'; ctx.fillRect(M, y, CW, 3);

  // 被試験機器
  y += 50; txt('【被試験機器】', M, y, 28, { bold: true });
  y += 30;
  const devCols = [['機種名', rep.model], ['製造番号（SN）', rep.sn], ['空中線電力（入力値）', `${m0.powerW} W`], ['測定日', [...new Set(dates)].join('，')], ['測定者', reportOperators(rep) || '（未記入）']];   // 測定者
  const dw = CW / devCols.length;
  devCols.forEach(([h, v], i) => {
    rect(M + i * dw, y, dw, 48, '#eeeeee'); txt(h, M + i * dw + dw / 2, y + 24, 22, { align: 'center' });
    rect(M + i * dw, y + 48, dw, 54); txt(v, M + i * dw + dw / 2, y + 75, 26, { align: 'center', maxW: dw - 16 });
  });
  y += 102;

  // 測定条件（機材）
  y += 55; txt('【測定条件（機材）】', M, y, 28, { bold: true });
  const p0 = m0.preset || PRESETS[m0.band];
  const corr = m0.attDb + m0.cableDb;
  const ver = String(m0.deviceVersion || '').split(/\r?\n/)[0];
  const eg = m0.extGain;
  const cond = [
    `スペクトラムアナライザ：${(DEVICE_PROFILES[m0.saModel || 'ZS407'] || DEVICE_PROFILES.ZS407).label}（${ver || 'FW 不明'}）`,   // ZS405 は「tinySA Ultra ZS405」（DEVICE_PROFILES の名前）
    m0.cableDb ? `外付けアッテネータ ${m0.attDb}dB，${cableText(m0)}（補正値 ${corr}dB），内蔵アッテネータ ${m0.intAtt}dB` : `外付けアッテネータ ${m0.attDb}dB（補正値 ${corr}dB），内蔵アッテネータ ${m0.intAtt}dB`,
    ...(m0.cableDb ? [] : [cableOmittedFor(rep)]),   // 損失を補正しない理由を 1 行で．v0.5.30：電力計の有無で文を切り替え
    eg && eg.applied ? `画面表示：本体の外部利得設定 ${eg.db}dB（ext_gain）で，補正後の値（${m0.cableDb ? '外付けアッテネータ・ケーブル損失' : '外付けアッテネータ'}を加えた値）を表示` : `画面表示：本体の値のまま（補正値 ${corr}dB を加えて読む）`,
    // 変調と帯域外を分け，帯域外は帯域ごとに 1 行（1 行が長くなり文字が詰まるため）．減衰値の基準も書く
    // スプリアス領域を変調した帯域があるときは帯域ごとに書く
    ...(bands.some((b) => rep.sel[b] && rep.sel[b].m.mod && rep.sel[b].m.mod.on)
      ? bands.filter((b) => rep.sel[b]).map((b) => `変調（${PRESETS[b].label}）：${modulationText(rep.sel[b].m)}`)
      : ['変調：無変調（FM 搬送波）']),
    // 帯域外・スプリアス領域の測定（判定）条件の詳細行は成績書に載せない（README に記載）
    `フィルタ：${bands.filter((b) => rep.sel[b]).map((b) => `${PRESETS[b].label} ${rep.sel[b].m.lpf ? '装着' : '未装着'}`).join('，')}`,
    ...(bands.some((b) => rep.sel[b] && meterText(rep.meter[b])) ? [`電力計の読み：${bands.filter((b) => rep.sel[b] && meterText(rep.meter[b])).map((b) => `${PRESETS[b].label} ${meterText(rep.meter[b])}`).join('，')}`] : []),
    ...equipmentLines(rep.equipText, equipSkipFor(rep))   // フィルタを付けていない帯域の欄も載せない   // equipment.ini．v0.5.30：電力計を使わなかったときは [電力計] を載せない
    // 搬送波付近 fc±1MHz の別画面の行も載せない（README に記載）
  ];
  const diffCond = bands.map((b) => rep.sel[b]).filter((x) => x && (x.m.attDb !== m0.attDb || x.m.cableDb !== m0.cableDb || x.m.intAtt !== m0.intAtt || x.m.powerW !== m0.powerW));
  if (diffCond.length) cond.push('※ 帯域により条件（ATT・電力）が異なります．各測定 CSV を参照してください');
  y += 22;
  for (const c of cond) { y += 38; txt('・' + c, M + 10, y, 23, { maxW: CW - 20 }); }

  // 測定結果
  y += 70; txt('【測定結果】', M, y, 28, { bold: true });
  y += 30;
  const cols = [['帯域', 250], ['区分', 140], ['測定周波数(MHz)', 210], ['実測値(dBm)', 165], ['減衰値(dBc)', 165], ['規格限度値', 290], ['判定', 134], ['フィルタ', 120]];
  let x = M;
  for (const [h, w] of cols) { rect(x, y, w, 50, '#eeeeee'); txt(h, x + w / 2, y + 25, 21, { align: 'center', maxW: w - 8 }); x += w; }
  y += 50;
  const RH = 56;
  const notes = [];
  const resRows = [];   // Word 用（PDF と同じ内容）
  let anyDeemed = false;
  for (const b of bands) {
    const r = rep.sel[b];
    const label = PRESETS[b].label;
    resRows.push(r ? { label, rr: reportRow(r.m, r.a) } : { label, rr: null });
    if (!r) {
      rect(M, y, CW, RH); txt(`${label}：未測定`, M + 20, y + RH / 2, 24);
      y += RH; continue;
    }
    const rr = reportRow(r.m, r.a);
    rect(M, y, cols[0][1], RH * 2);
    txt(rr.band, M + cols[0][1] / 2, y + 30, 24, { align: 'center', bold: true });
    txt(`${rr.fcMHz}MHz${rr.modOn ? '' : ' 無変調'}`, M + cols[0][1] / 2, y + 62, 20, { align: 'center' });   // 変調したときは測定条件の「変調」の行で説明
    txt(`搬送波 ${rr.carrierDbm}dBm`, M + cols[0][1] / 2, y + 90, 20, { align: 'center' });
    const rows = [
      ['帯域外', rr.oobFreq, rr.oobDbm, rr.oobDbc, rr.oobLimit, rr.oobJ],
      ['スプリアス', rr.spurFreq, rr.spurDbm, rr.spurDbc, rr.spurLimit, rr.spurJ]
    ];
    rows.forEach((vals, k) => {
      let xx = M + cols[0][1];
      vals.forEach((v, i) => {
        const w = cols[i + 1][1];
        const ng = (i === 5 && (v === '不適合' || v === '測定無効'));
        rect(xx, y + k * RH, w, RH);
        txt(v || '-', xx + w / 2, y + k * RH + RH / 2, i === 4 ? 19 : 23, { align: 'center', maxW: w - 10, color: ng ? '#c00000' : '#000000', bold: i === 5 });
        xx += w;
      });
    });
    const lx = M + CW - cols[7][1];
    rect(lx, y, cols[7][1], RH * 2); txt(rr.lpf, lx + cols[7][1] / 2, y + RH, 24, { align: 'center' });
    // 測定器の下限の範囲（rr.note）は，下の「除外・判定不可とした点」に含めて載せる
    if (rr.deemed) anyDeemed = true;
    y += RH * 2;
  }
  for (const b of bands) {
    const r = rep.sel[b];
    if (r?.m.rsp && !r.a.oobSkipped) notes.push(`${PRESETS[b].label} 帯域外：${sdrName(r.m.rsp)} ${r.m.rsp.meta.captured_at.slice(0, 10)}（${rspLabel(r.m.rsp, r.a.carrierOob)}）`);
  }
  if (CONFIG.report.methodNote) notes.push(CONFIG.report.methodNote);
  // deemedNote の 1 文に代えて，除外・判定不可とした点を周波数・減衰値・理由で載せる
  notes.push(...excludedPointLines(rep));
  if (CONFIG.report.markerNote && bands.some((b) => rep.sel[b] && !rep.sel[b].m.rsp && !rep.sel[b].a.oobSkipped)) notes.push(CONFIG.report.markerNote);   // 帯域外の画面を載せるとき
  notes.push($('chkRepresentative').checked
    ? 'F7Wなどの各変調方式を代表してF3Eで測定しています．'
    : CONFIG.report.modeNote);
  if (bands.some((b) => rep.sel[b] && rep.sel[b].m.mod && rep.sel[b].m.mod.on)) notes.push(...(CONFIG.report.modulationNotes || []));
  // 長い注記は折り返す（2 行目以降は字下げ）
  ctx.font = `20px ${FONT}`;
  for (const n of notes) {
    let line = '※ ', first = true;
    // 英数字の並び（周波数・dBc の数）は分けない．句読点・閉じ括弧は前の語に付ける（行頭に来ないように）
    const toks = [];
    for (const t of String(n).match(/[A-Za-z0-9.+\-±]+|./gu) || []) {
      if (toks.length && /^[．，。、）」,.]$/.test(t)) toks[toks.length - 1] += t; else toks.push(t);
    }
    for (const tk of toks) {
      if (ctx.measureText(line + tk).width > CW - 20 && line.trim().length > 1) { y += first ? 34 : 28; txt(line, M + 10, y, 20); line = '　 '; first = false; ctx.font = `20px ${FONT}`; }
      line += tk;
    }
    y += first ? 34 : 28; txt(line, M + 10, y, 20, { maxW: CW - 20 }); ctx.font = `20px ${FONT}`;
  }

  // 画面（ZS407 の画面そのまま）
  // 2 ページ．1 ページ目に表と 144MHz帯の画面，2 ページ目に 430MHz帯の画面（帯域ごとに 帯域外・全域・拡大 の最大 3 枚）
  // 画面は全部 2 ページ目に置く．左の列が 144MHz帯，右の列が 430MHz帯，上から 帯域外・全域・拡大（帯域が 1 つのときも同じ）
  const bandSlots = [];
  for (const [pi, b] of bands.entries()) {
    const r = rep.sel[b];
    const p = r ? (r.m.preset || PRESETS[b]) : PRESETS[b];
    if (r && !r.a.oobSkipped) bandSlots.push({ band: pi, kind: 'oob', img: r.m.submitImgs && r.m.submitImgs.oob, cap: r.m.rsp ? `${PRESETS[b].label} 帯域外 ${sdrName(r.m.rsp)} 再描画（ENBW ${r.m.rsp.enbw.toFixed(1)} Hz・${rspLabel(r.m.rsp, r.a.carrierOob)}）` : `${PRESETS[b].label} 帯域外（fc±${p.oob.spanHz / 2e3}kHz，RBW ${p.oob.rbwKHz}kHz）` });
    const sr = p.spur.ranges;
    // 測っていない帯域（シングルバンド機など）の「画像なし」の枠は出さない
    // 画面の範囲は，高調波を点に乗せるため判定範囲より少し広い（144MHz帯は 0Hz から）
    const scr = r && r.m.screens ? r.m.screens.find((x) => x.id === 'spur1') : null;
    const scrTxt = scr && sr.length === 1 ? `画面 ${fmtHz(scr.startHz)}〜${fmtHz(scr.stopHz)}・判定 ${fmtHz(sr[0].startHz)}〜${fmtHz(sr[0].stopHz)}` : `${fmtHz(sr[0].startHz)}〜${fmtHz(sr[sr.length - 1].stopHz)}`;
    if (r) bandSlots.push({ band: pi, kind: 'spur', img: r && r.m.submitImgs && r.m.submitImgs.spur, cap: r ? `${PRESETS[b].label} スプリアス領域（${scrTxt}${sr.length === 1 ? `，RBW ${sr[0].rbwKHz}kHz` : ''}）` : `${PRESETS[b].label} スプリアス領域（未測定）` });
    // 拡大画面
    const zs = r && r.m.screens ? r.m.screens.find((x) => x.id === 'zoom') : null;
    if (zs && rep.zoomInReport) bandSlots.push({ band: pi, kind: 'zoom', img: r.m.submitImgs && r.m.submitImgs.zoom, cap: `${PRESETS[b].label} スプリアス 拡大（${fmtHz(zs.startHz)}〜${fmtHz(zs.stopHz)}，RBW ${zs.rbwKHz}kHz）` });
  }
  // 画面が 3 枚以内なら，1 ページ目の表と注記の下に 1 段 3 列（帯域外・144MHz帯 全域・430MHz帯 全域）で並べ，A4 1 枚にする
  const onePage = bandSlots.length <= 3;
  const NCOL_PDF = onePage ? 3 : 2;
  // 段（種類）×列（帯域）に並べ直す．その種類の画面が無い帯域は空き（empty）
  const slots = [];
  if (onePage) for (const kind of ['oob', 'spur', 'zoom']) for (const sl of bandSlots.filter((x) => x.kind === kind)) slots.push({ ...sl, page: 0 });
  else for (const kind of ['oob', 'spur', 'zoom']) {
    const row = bands.map((b, bi) => bandSlots.find((sl) => sl.band === bi && sl.kind === kind) || null);
    if (row.every((sl) => !sl)) continue;
    for (const sl of row) slots.push(sl ? { ...sl, page: 1 } : { page: 1, empty: true });
  }
  const nPages = Math.max(1, ...slots.map((sl) => sl.page + 1));

  // 1 ページ分の画面を 2 列で貼る．入りきらないときは縦横比（3:2）を保って縮める（v0.5.15．省略しない）
  const placeSlots = async (c, list, yTop, yBottom, placed, ncol = 2) => {   // ncol（3 列は 1 ページにするとき）
    const t = (s, x, yy, px, o = {}) => { c.font = `${o.bold ? 'bold ' : ''}${px}px ${FONT}`; c.fillStyle = o.color || '#000000'; c.textAlign = o.align || 'left'; c.textBaseline = 'middle'; if (o.maxW) c.fillText(String(s), x, yy, o.maxW); else c.fillText(String(s), x, yy); };
    let IW = ncol === 3 ? Math.floor((CW - 2 * 30) / 3) : 720, IH = Math.round(IW / 1.5), GAP = ncol === 3 ? 30 : CW - 2 * IW;
    const rowsN = Math.ceil(list.length / ncol);
    const capH = ncol === 3 ? 58 : 34;   // 3 列のときは見出しを 2 行にする
    const per = Math.floor((yBottom - yTop) / Math.max(1, rowsN)) - capH - 30;   // 1 段の画像の高さ（見出し 34・段の間 30）
    if (per < IH) { IH = Math.max(200, per); IW = Math.round(IH * 1.5); GAP = ncol === 3 ? 30 : CW - 2 * IW; }
    let yy = yTop;
    for (let i = 0; i < list.length; i += ncol) {
      for (let k = 0; k < ncol && i + k < list.length; k++) {
        const sl = list[i + k];
        if (sl.empty) continue;   // 空き（その帯域にこの種類の画面が無い）
        const sx = M + k * (IW + GAP);
        const ci = sl.cap.indexOf('（');
        if (ncol === 3 && ci > 0) {   // 「144MHz帯 スプリアス領域」と「（画面 …）」の 2 行に分ける
          t(sl.cap.slice(0, ci), sx, yy + 14, 20, { maxW: IW });
          t(sl.cap.slice(ci), sx, yy + 38, 17, { maxW: IW });
        } else t(sl.cap, sx, yy + 14, 21, { maxW: IW });
        const iy = yy + capH;
        if (sl.img) {
          const bm = await createImageBitmap(sl.img);
          c.imageSmoothingEnabled = true;
          c.drawImage(bm, sx, iy, IW, IH);
          placed.push({ img: sl.img, x: sx, y: iy, w: IW, h: IH });   // PDF には元の PNG を別の画像として重ねる
        } else {
          c.fillStyle = '#f2f2f2'; c.fillRect(sx, iy, IW, IH);
          t('画像なし（未測定，または区間ごとの画面で測定）', sx + IW / 2, iy + IH / 2, 22, { align: 'center', color: '#555555' });
        }
        c.strokeStyle = '#000000'; c.lineWidth = 2; c.strokeRect(sx, iy, IW, IH);
      }
      yy += capH + IH + 30;
    }
    return yy;
  };

  // 注記（最後のページの下）
  const srcs = bands.map((b) => rep.sel[b]).filter((x) => x).map((x) => (String(x.saved || '').split(' / ')[0].split('/').pop()));
  const foot = [
    `測定データ（全点・判定不可/見なし合格の点・各画面のデータ）：${srcs.join('，')}`,
    '判定は記載した測定条件と測定点に限ります．'
  ];
  const drawFoot = (c) => {
    let fy = H - M - foot.length * 32 + 10 - 30;
    c.fillStyle = '#000000'; c.fillRect(M, fy - 26, CW, 2);
    for (const f of foot) { c.font = `19px ${FONT}`; c.fillStyle = '#222222'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(f, M, fy, CW); fy += 32; }
  };
  const footH = foot.length * 32 + 30 + 30;
  const placedImgs = [];
  const pages = [cv];
  // 1 ページ目
  y += 40;
  await placeSlots(ctx, slots.filter((sl) => sl.page === 0), y, H - M - (nPages === 1 ? footH : 40) - 20, placedImgs, NCOL_PDF);
  if (nPages === 1) drawFoot(ctx);
  txt(`1 / ${nPages}`, W / 2, H - 40, 20, { align: 'center', color: '#333333' });
  cv.reportImages = { W, H, list: placedImgs };
  // 2 ページ目以降
  for (let pg = 1; pg < nPages; pg++) {
    const c2 = document.createElement('canvas');
    c2.width = W; c2.height = H;
    const x2 = c2.getContext('2d');
    x2.fillStyle = '#ffffff'; x2.fillRect(0, 0, W, H);
    x2.font = `bold 30px ${FONT}`; x2.fillStyle = '#000000'; x2.textAlign = 'left'; x2.textBaseline = 'middle';
    x2.fillText(`スプリアス発射の強度 測定結果（${rep.model}　${rep.sn}）`, M, 100, CW);
    x2.fillRect(M, 130, CW, 3);
    const pl = [];
    await placeSlots(x2, slots.filter((sl) => sl.page === pg), 170, H - M - (pg === nPages - 1 ? footH : 40) - 20, pl);
    if (pg === nPages - 1) drawFoot(x2);
    x2.font = `20px ${FONT}`; x2.fillStyle = '#333333'; x2.textAlign = 'center'; x2.fillText(`${pg + 1} / ${nPages}`, W / 2, H - 40);
    c2.reportImages = { W, H, list: pl };
    pages.push(c2);
  }
  // Word（.docx）用に，PDF に描いた内容をそのまま渡す
  cv.reportContent = { title: 'スプリアス発射の強度 測定結果', created: `作成 ${isoLocal(createdAt).replace('T', ' ').slice(0, 16)}　スプリアス測定支援 v${APP_VERSION}${MOCK ? '　【模擬データ】' : ''}`,
    devCols, cond, cols, resRows, notes, slots, ncol: NCOL_PDF, foot, model: rep.model, sn: rep.sn };   // ncol
  cv.pages = pages;   // ページの canvas（1 ページ目は cv 自身）
  return cv;
}

// PDF に重ねる画面キャプチャ（元の PNG の画素のまま．RGB を deflate で圧縮）
async function pdfImageOverlays(cv) {
  const ri = cv.reportImages;
  if (!ri || !ri.list.length || typeof CompressionStream === 'undefined') return [];
  const out = [];
  for (const p of ri.list) {
    const bm = await createImageBitmap(p.img);
    const oc = new OffscreenCanvas(bm.width, bm.height);
    const c2 = oc.getContext('2d');
    c2.drawImage(bm, 0, 0);
    const px = c2.getImageData(0, 0, bm.width, bm.height).data;
    const rgb = new Uint8Array(bm.width * bm.height * 3);
    for (let i = 0, j = 0; i < px.length; i += 4) { rgb[j++] = px[i]; rgb[j++] = px[i + 1]; rgb[j++] = px[i + 2]; }
    const data = new Uint8Array(await new Response(new Blob([rgb]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    out.push({ wPx: bm.width, hPx: bm.height, data, x: p.x / ri.W, y: p.y / ri.H, w: p.w / ri.W, h: p.h / ri.H });
  }
  return out;
}

// INI の読み取り（[セクション] と 名前=値．; # はコメント）．順番を保つ
function parseIni(text) {
  const out = []; let cur = null;
  for (const raw of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;
    const m = line.match(/^\[(.+)\]$/);
    if (m) { cur = { name: m[1].trim(), items: [] }; out.push(cur); continue; }
    const i = line.indexOf('=');
    if (i < 0 || !cur) continue;
    cur.items.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
  return out;
}

// 成績書の機材の行（値のある項目だけ）．例「電力計：SW-33PLUS（接続位置 無線機と外付けATTの間）」
function equipmentLines(text, skip = []) {
  const lines = [];
  for (const sec of parseIni(text)) {
    if (equipSkipped(sec.name, skip)) continue;   // v0.5.30．v0.6.1：帯域名を含む欄も
    const items = sec.items.filter(([, v]) => v);
    if (!items.length) continue;
    const name = items.find(([k]) => k === '名称');
    const kind = items.find(([k]) => k === '種類');   // フィルタの種類は名称の前に出す（例「BSF XX」）
    const rest = items.filter(([k]) => k !== '名称' && k !== '種類').map(([k, v]) => `${k} ${v}`);
    const head = [kind ? kind[1] : '', name ? name[1] : ''].filter(Boolean).join(' ');
    lines.push(`${sec.name}：${head}${rest.length ? `（${rest.join('，')}）` : ''}`);
  }
  return lines;
}

// 成績書に載せない欄．電力計を使わなかったとき [電力計]，成績書の測定がフィルタなし（または測っていない）帯域は，その帯域名を名前に含む欄
function equipSkipFor(rep) {
  const skip = rep.meterUsed === false ? ['電力計'] : [];
  for (const b of Object.keys(PRESETS)) if (!(rep.sel && rep.sel[b] && rep.sel[b].m.lpf)) skip.push({ contains: PRESETS[b].label });
  return skip;
}

function equipSkipped(name, skip) { return skip.some((x) => typeof x === 'string' ? x === name : name.includes(x.contains)); }

let equipSavedText = null;   // 最後に読んだ・保存した equipment.ini の中身

async function loadEquipment() {
  const fn = CONFIG.equipment.fileName;
  try {
    if (await appStore.exists([], fn)) {
      const f = await appStore.read([], fn);
      equipSavedText = (await f.text()).replace(/^\uFEFF/, '');
      log(`機材設定を読み込みました：${fn}`);
    } else {
      equipSavedText = CONFIG.equipment.template;
      await appStore.write([], fn, new Blob([equipSavedText], { type: 'text/plain' }));
      log(`機材設定のひな形を作成しました：${fn}`);
    }
    $('equipText').value = equipSavedText;
    $('equipStatus').textContent = `${appStore.root}\\${fn}（${equipmentLines(equipSavedText).length} 項目）`;
  } catch (e) { equipSavedText = null; log('機材設定の読み込みエラー：' + e.message); $('equipStatus').textContent = '読み込み失敗：' + e.message; }
}

async function saveEquipment() {
  const fn = CONFIG.equipment.fileName;
  const text = $('equipText').value;
  await appStore.write([], fn, new Blob([text], { type: 'text/plain' }), true);
  equipSavedText = text;
  $('equipStatus').textContent = `${appStore.root}\\${fn}（${equipmentLines(equipSavedText).length} 項目・保存済み）`;
  log(`機材設定を保存しました：${fn}`);
}

// 電力計の読み（帯域ごと）．空欄は null
function meterReading(band) {
  const sfx = band === '144MHz' ? '144' : '430';
  if (!meterUsed()) return { w: null, swr: null };   // 電力計を使わなかったときは読みなし
  const w = $('inMeterW' + sfx).value.trim(), swr = $('inSwr' + sfx).value.trim();
  return { w: w === '' ? null : Number(w), swr: swr === '' ? null : Number(swr) };
}

// 「通過形電力計を使用した」のチェック（無い画面ではオン扱い）
function meterUsed() { const c = $('chkMeterUsed'); return !c || c.checked; }

function cableOmittedFor(rep) { return rep && rep.meterUsed === false ? CONFIG.report.cableOmittedTextNoMeter : CONFIG.report.cableOmittedText; }

// 電力計の使用有無を保存し，使用しない場合は指示値の入力欄を無効にする．
function setupMeterUsed() {
  const c = $('chkMeterUsed'); if (!c) return;
  c.checked = appStore.getItem(CONFIG.report.meterUsedStorageKey) !== '0';
  const apply = () => { for (const id of ['inMeterW144', 'inSwr144', 'inMeterW430', 'inSwr430']) if ($(id)) $(id).disabled = !c.checked; };
  c.addEventListener('change', () => { appStore.setItem(CONFIG.report.meterUsedStorageKey, c.checked ? '1' : '0'); apply(); });
  apply();
}

function meterText(mr) {
  if (!mr || (mr.w === null && mr.swr === null)) return '';
  return [mr.w !== null ? `${mr.w}W` : '', mr.swr !== null ? `SWR ${mr.swr}` : ''].filter((x) => x).join('／');
}

// 成績書の測定者（選んだ測定の測定者．帯域で違えば両方）
function reportOperators(rep) {
  const ops = Object.keys(PRESETS).map((b) => rep.sel[b]).filter((x) => x && x.m.operator).map((x) => x.m.operator);
  return [...new Set(ops)].join('，');
}

// ケーブル損失の表記（0 のときは「省略」）
function cableText(m) {
  return m.cableDb ? `ケーブル損失 ${m.cableDb}dB` : CONFIG.report.cableOmittedText;
}

// ZIP（無圧縮・外部ライブラリなし）．files = [{ name, data: Uint8Array }]
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();

function crc32(d) { let c = 0xFFFFFFFF; for (let i = 0; i < d.length; i++) c = CRC_TABLE[(c ^ d[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

function zipStore(files, date) {
  const enc = new TextEncoder();
  const dosT = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const dosD = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const locals = [], centrals = []; let off = 0;
  for (const f of files) {
    const nm = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dosT, true); h.setUint16(12, dosD, true); h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true);
    h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
    locals.push(new Uint8Array(h.buffer), nm, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, dosT, true); c.setUint16(14, dosD, true); c.setUint32(16, crc, true); c.setUint32(20, sz, true); c.setUint32(24, sz, true);
    c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    centrals.push(new Uint8Array(c.buffer), nm);
    off += 30 + nm.length + sz;
  }
  const cdSize = centrals.reduce((s, b) => s + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
  const parts = [...locals, ...centrals, new Uint8Array(e.buffer)];
  const out = new Uint8Array(parts.reduce((s, b) => s + b.length, 0)); let o = 0;
  for (const b of parts) { out.set(b, o); o += b.length; }
  return out;
}

// 成績書の Word（.docx）．c = drawReportPage が返した reportContent（PDF と同じ内容）
async function buildReportDocx(c, title, createdAt) {
  const enc = new TextEncoder();
  const esc = (x) => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const F = esc(CONFIG.report.docxFont);
  const run = (t, o = {}) => `<w:r><w:rPr>${o.bold ? '<w:b/>' : ''}${o.color ? `<w:color w:val="${o.color}"/>` : ''}<w:sz w:val="${o.sz || 20}"/></w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
  const para = (inner, o = {}) => `<w:p><w:pPr>${o.borderTop ? '<w:pBdr><w:top w:val="single" w:sz="8" w:space="4" w:color="000000"/></w:pBdr>' : ''}${o.borderBottom ? '<w:pBdr><w:bottom w:val="single" w:sz="12" w:space="4" w:color="000000"/></w:pBdr>' : ''}<w:spacing w:before="${o.before || 0}" w:after="${o.after || 0}"/>${o.align ? `<w:jc w:val="${o.align}"/>` : ''}${o.keepNext ? '<w:keepNext/>' : ''}</w:pPr>${inner}</w:p>`;
  const PAGE_W = 11906, PAGE_H = 16838, MAR = 1000, TW = PAGE_W - 2 * MAR;   // A4（twip）
  const cell = (w, inner, o = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${o.span ? `<w:gridSpan w:val="${o.span}"/>` : ''}${o.vMerge ? `<w:vMerge${o.vMerge === 'restart' ? ' w:val="restart"' : ''}/>` : ''}${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>${inner || '<w:p/>'}</w:tc>`;
  const tbl = (widths, rows, borders = true) => `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((s, x) => s + x, 0)}" w:type="dxa"/><w:tblLayout w:type="fixed"/>${borders ? '<w:tblBorders><w:top w:val="single" w:sz="8" w:color="000000"/><w:left w:val="single" w:sz="8" w:color="000000"/><w:bottom w:val="single" w:sz="8" w:color="000000"/><w:right w:val="single" w:sz="8" w:color="000000"/><w:insideH w:val="single" w:sz="8" w:color="000000"/><w:insideV w:val="single" w:sz="8" w:color="000000"/></w:tblBorders>' : '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>'}<w:tblCellMar><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows.map((r) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r}</w:tr>`).join('')}</w:tbl>`;
  const B = [];
  B.push(para(run(c.title, { bold: true, sz: 32 }), { after: 60 }));
  B.push(para(run(c.created, { sz: 16, color: '333333' }), { align: 'right', after: 120, borderBottom: true }));
  // 被試験機器
  B.push(para(run('【被試験機器】', { bold: true, sz: 22 }), { before: 200, after: 80, keepNext: true }));
  {
    const n = c.devCols.length, w = Math.floor(TW / n), ws = Array(n).fill(w);
    B.push(tbl(ws, [
      c.devCols.map(([h]) => cell(w, para(run(h, { sz: 18 }), { align: 'center' }), { fill: 'EEEEEE' })).join(''),
      c.devCols.map(([, v]) => cell(w, para(run(v, { sz: 20 }), { align: 'center', before: 40, after: 40 }))).join('')
    ]));
  }
  // 測定条件（機材）
  B.push(para(run('【測定条件（機材）】', { bold: true, sz: 22 }), { before: 240, after: 80, keepNext: true }));
  for (const t of c.cond) B.push(para(run('・' + t, { sz: 18 }), { after: 40 }));
  // 測定結果（PDF と同じ列幅の比）
  B.push(para(run('【測定結果】', { bold: true, sz: 22 }), { before: 240, after: 80, keepNext: true }));
  {
    const totalPx = c.cols.reduce((s, x) => s + x[1], 0);
    const ws = c.cols.map((x) => Math.floor(TW * x[1] / totalPx));
    const rows = [c.cols.map(([h], i) => cell(ws[i], para(run(h, { sz: 16 }), { align: 'center' }), { fill: 'EEEEEE' })).join('')];
    for (const { label, rr } of c.resRows) {
      if (!rr) { rows.push(cell(TW, para(run(`${label}：未測定`, { sz: 20 })), { span: ws.length })); continue; }
      const sub = [['帯域外', rr.oobFreq, rr.oobDbm, rr.oobDbc, rr.oobLimit, rr.oobJ], ['スプリアス', rr.spurFreq, rr.spurDbm, rr.spurDbc, rr.spurLimit, rr.spurJ]];
      sub.forEach((vals, k) => {
        let r = '';
        r += k === 0
          ? cell(ws[0], para(run(rr.band, { bold: true, sz: 20 }), { align: 'center' }) + para(run(`${rr.fcMHz}MHz${rr.modOn ? '' : ' 無変調'}`, { sz: 16 }), { align: 'center' }) + para(run(`搬送波 ${rr.carrierDbm}dBm`, { sz: 16 }), { align: 'center' }), { vMerge: 'restart' })
          : cell(ws[0], '', { vMerge: 'cont' });
        vals.forEach((v, i) => {
          const ng = i === 5 && (v === '不適合' || v === '測定無効');
          r += cell(ws[i + 1], para(run(v || '-', { sz: i === 4 ? 14 : (i === 0 ? 16 : 18), bold: i === 5, color: ng ? 'C00000' : null }), { align: 'center', before: 60, after: 60 }));
        });
        r += k === 0 ? cell(ws[7], para(run(rr.lpf, { sz: 20 }), { align: 'center' }), { vMerge: 'restart' }) : cell(ws[7], '', { vMerge: 'cont' });
        rows.push(r);
      });
    }
    B.push(tbl(ws, rows));
  }
  for (const n of c.notes) B.push(para(run('※ ' + n, { sz: 16 }), { before: 40 }));
  // 画面（ZS407 の画面そのまま．PDF で入りきらなかった画面も含めて全部載せる）
  const media = [], rels = [];
  // 帯域ごとの画面（最大 3 枚）を 1 段に並べる（3 列）．1 ページ目に 144MHz帯，2 ページ目に 430MHz帯
  // PDF と同じく 2 列（左 144MHz帯・右 430MHz帯），上から 帯域外・全域・拡大．改ページしてから載せる
  // 画面が 3 枚以内のときは 1 段 3 列，改ページしない（PDF と同じ）．ページの区切りは Word が決める
  const NCOL = c.ncol || 2;
  const colW = Math.floor(TW / NCOL);
  const imgW = Math.round((colW - 120) * 635);   // EMU（1 twip = 635 EMU）
  const imgXml = async (blob, idx) => {
    const bm = await createImageBitmap(blob);
    const h = Math.round(imgW * bm.height / bm.width);
    const rid = `rIdImg${idx}`;
    media.push({ name: `word/media/image${idx}.png`, data: new Uint8Array(await blob.arrayBuffer()) });
    rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${idx}.png"/>`);
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${imgW}" cy="${h}"/><wp:docPr id="${idx}" name="screen${idx}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${idx}" name="screen${idx}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${imgW}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  };
  // PDF と同じく，ページ（帯域）ごとに分ける．2 ページ目以降は改ページしてから
  let idx = 1;
  const pagesN = [...new Set(c.slots.map((sl) => sl.page || 0))];
  for (const [gi, pgN] of pagesN.entries()) {
    const list = c.slots.filter((sl) => (sl.page || 0) === pgN);
    if (pgN > 0) B.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');   // 1 ページ目より後の画面は改ページしてから
    B.push(para(run(pgN === 0 ? '【測定画面】' : `【測定画面】（${c.model || ''}　${c.sn || ''}）`, { bold: true, sz: 22 }), { before: pgN === 0 ? 240 : 0, after: 80, keepNext: true }));
    const rowsImg = [];
    for (let i = 0; i < list.length; i += NCOL) {
      let r = '';
      for (let k = 0; k < NCOL; k++) {
        const sl = list[i + k];
        if (!sl || sl.empty) { r += cell(colW, ''); continue; }   // 空き
        const pic = sl.img ? para(await imgXml(sl.img, idx++), { align: 'center' }) : para(run('画像なし（未測定，または区間ごとの画面で測定）', { sz: 16, color: '555555' }), { align: 'center', before: 600, after: 600 });
        r += cell(colW, para(run(sl.cap, { sz: 16 }), { after: 40 }) + pic);
      }
      rowsImg.push(r);
    }
    B.push(tbl(Array(NCOL).fill(colW), rowsImg, false));
  }
  // 注記
  c.foot.forEach((f, i) => B.push(para(run(f, { sz: 16, color: '222222' }), { before: i === 0 ? 240 : 20, borderTop: i === 0 })));
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${B.join('')}<w:sectPr><w:pgSz w:w="${PAGE_W}" w:h="${PAGE_H}"/><w:pgMar w:top="${MAR}" w:right="${MAR}" w:bottom="${MAR}" w:left="${MAR}" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${F}" w:eastAsia="${F}" w:hAnsi="${F}" w:cs="${F}"/><w:sz w:val="20"/><w:lang w:val="en-US" w:eastAsia="ja-JP"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${rels.join('')}</Relationships>`;
  const iso = createdAt.toISOString().replace(/\.\d+Z$/, 'Z');
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>`;
  const app = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Spurious measurement assistant v${APP_VERSION}</Application></Properties>`;
  return zipStore([
    { name: '[Content_Types].xml', data: enc.encode(ct) },
    { name: '_rels/.rels', data: enc.encode(rootRels) },
    { name: 'docProps/core.xml', data: enc.encode(core) },
    { name: 'docProps/app.xml', data: enc.encode(app) },
    { name: 'word/document.xml', data: enc.encode(documentXml) },
    { name: 'word/styles.xml', data: enc.encode(stylesXml) },
    { name: 'word/_rels/document.xml.rels', data: enc.encode(docRels) },
    ...media
  ], createdAt);
}

// JPEG をページごとに A4 全面に置いた PDF（外部ライブラリなし）．v0.5.34：複数ページ（pages = [{ jpg, wPx, hPx, overlays }]）
function jpegToPdf(pages, title) {   // overlays = 画面キャプチャ（元の画素のまま，ページ上の位置は 0〜1 の割合）
  const enc = new TextEncoder();
  const parts = []; let len = 0; const offs = [];
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const PW = 595.28, PH = 841.89;
  push('%PDF-1.4\n%âãÏÓ\n');
  const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n`); for (const b of [].concat(body)) push(b); push('\nendobj\n'); };
  const hex = (s) => '<FEFF' + Array.from(s).map((ch) => { const c = ch.codePointAt(0); return c > 0xffff ? '' : c.toString(16).padStart(4, '0').toUpperCase(); }).join('') + '>';
  // 番号：1 カタログ，2 ページ一覧，3 情報，4 以降にページごと（ページ・JPEG・内容・重ねる画像）
  let n = 4;
  const pg = pages.map((p) => { const o = { page: n, img: n + 1, cont: n + 2, ov: p.overlays.map((_, i) => n + 3 + i) }; n += 3 + p.overlays.length; return o; });
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pg.map((o) => `${o.page} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  obj(3, `<< /Title ${hex(title)} /Producer (Spurious measurement assistant v${APP_VERSION}) >>`);
  pages.forEach((p, k) => {
    const o = pg[k];
    obj(o.page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${o.img} 0 R${o.ov.map((nn, i) => ` /Im${i + 1} ${nn} 0 R`).join('')} >> >> /Contents ${o.cont} 0 R >>`);
    obj(o.img, [`<< /Type /XObject /Subtype /Image /Width ${p.wPx} /Height ${p.hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`, p.jpg, '\nendstream']);
    const content = `q\n${PW} 0 0 ${PH} 0 0 cm\n/Im0 Do\nQ\n` + p.overlays.map((v, i) => `q\n${(v.w * PW).toFixed(3)} 0 0 ${(v.h * PH).toFixed(3)} ${(v.x * PW).toFixed(3)} ${((1 - v.y - v.h) * PH).toFixed(3)} cm\n/Im${i + 1} Do\nQ\n`).join('');
    obj(o.cont, `<< /Length ${enc.encode(content).length} >>\nstream\n${content}endstream`);
    p.overlays.forEach((v, i) => obj(o.ov[i], [`<< /Type /XObject /Subtype /Image /Width ${v.wPx} /Height ${v.hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${v.data.length} >>\nstream\n`, v.data, '\nendstream']));
  });
  const nObj = n - 1;
  const xref = len;
  let x = `xref\n0 ${nObj + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= nObj; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  push(x);
  push(`trailer\n<< /Size ${nObj + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len); let o = 0;
  for (const b of parts) { out.set(b, o); o += b.length; }
  return out;
}

async function makeReport(rep) {
  if (!rep) throw new Error('測定結果がありません');
  if (equipSavedText !== null && $('equipText').value.replace(/\r\n/g, '\n') !== equipSavedText.replace(/\r\n/g, '\n')) await saveEquipment();   // 編集中の機材は保存してから使う
  const createdAt = new Date();
  const cv = await drawReportPage(rep, createdAt);
  // ページごとに JPEG にし，画面は元の PNG のまま重ねる
  const pdfPages = [];
  for (const pc of cv.pages || [cv]) {
    const jpgBlob = await new Promise((res) => pc.toBlob(res, 'image/jpeg', CONFIG.report.jpegQuality));
    pdfPages.push({ jpg: new Uint8Array(await jpgBlob.arrayBuffer()), wPx: pc.width, hPx: pc.height, overlays: await pdfImageOverlays(pc) });
  }
  const dir = unitDir(rep);
  const base = `${safeName(rep.model)}_${safeName(rep.sn)}_${stampYYMMDDHHMM(createdAt)}_report`;
  let name = base;
  for (let n = 2; await appStore.exists(dir, name + '.pdf') || await appStore.exists(dir, name + '.csv') || await appStore.exists(dir, name + '.docx'); n++) name = `${base}_${n}`;
  const pdf = jpegToPdf(pdfPages, `${rep.model} ${rep.sn} スプリアス測定結果`);   // 画面は元の PNG のまま重ねる．v0.5.34：複数ページ
  await appStore.write(dir, name + '.pdf', new Blob([pdf], { type: 'application/pdf' }));
  // 同じ内容の Word（.docx）
  if (CONFIG.report.docx) {
    const docx = await buildReportDocx(cv.reportContent, `${rep.model} ${rep.sn} スプリアス測定結果`, createdAt);
    await appStore.write(dir, name + '.docx', new Blob([docx], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
  }
  // 同じ内容の CSV
  const L = ['[INFO]', csvRow(['key', 'value'])];
  for (const r of [['file_name', name], ['app_version', APP_VERSION], ['mock_data', MOCK ? 'YES（模擬データ・実測ではない）' : 'NO'], ['created_at', isoLocal(createdAt)], ['model', rep.model], ['serial_number', rep.sn], ['operator', reportOperators(rep)], ['method_note', CONFIG.report.methodNote || ''], ['excluded_points', excludedPointLines(rep).join(' / ')], ['cable_loss_note', rep.sel && Object.values(rep.sel).some((x) => x && !x.m.cableDb) ? cableOmittedFor(rep) : ''], ['meter_used', rep.meterUsed === false ? 0 : 1], ['lpf_note', CONFIG.lpfNote], ['oob_report_choice', rep.oobReportChoice || 'all'], ['zoom_in_report', rep.zoomInReport ? 1 : 0], ['oob_omitted_bands', (rep.oobOmitted || []).map((x) => `${x.band}（測定時の判定 ${x.origJudgement}${x.origDbc !== null ? ` ${x.origDbc.toFixed(1)}dBc` : ''}）`).join(' / ')]]) L.push(csvRow(r));   // 成績書で省略した帯域外   // meter_used
  // 電力計の読み（判定には使わない．参考に ZS407 の搬送波との差）・機材
  for (const b of Object.keys(PRESETS)) {
    const mr = rep.meter[b], r = rep.sel[b];
    L.push(csvRow([`meter_power_W_${b}`, mr.w ?? '']));
    L.push(csvRow([`meter_swr_${b}`, mr.swr ?? '']));
    L.push(csvRow([`carrier_minus_meter_dB_${b}`, r && mr.w > 0 && isFinite(r.a.carrier.c) ? (r.a.carrier.c - 10 * Math.log10(mr.w * 1000)).toFixed(2) : '']));
  }
  for (const sec of parseIni(rep.equipText)) if (!equipSkipped(sec.name, equipSkipFor(rep))) for (const [k, v] of sec.items) L.push(csvRow([`equipment_${sec.name}_${k}`, v]));   // 電力計を使わなかったときは載せない
  L.push('', '[REPORT]', csvRow(REPORT_COLS.map((c) => c[0])));
  for (const b of Object.keys(PRESETS)) { const r = rep.sel[b]; if (r) { const rr = reportRow(r.m, r.a); L.push(csvRow(REPORT_COLS.map((c) => rr[c[1]]))); } }
  L.push('', '[SOURCES]', csvRow(['band', 'measurement']));
  for (const b of Object.keys(PRESETS)) { const r = rep.sel[b]; if (r) L.push(csvRow([b, r.saved || ''])); }
  await appStore.write(dir, name + '.csv', new Blob(['﻿' + L.join('\r\n') + '\r\n'], { type: 'text/csv' }));
  const message = `${DATA_DIR}/${safeName(rep.model)}/${safeName(rep.sn)}/${name}.pdf / ${CONFIG.report.docx ? '.docx / ' : ''}.csv${reportOperators(rep) ? '' : '（測定者が未記入です）'}`;
  return { message, pages: cv.pages || [cv] };
}
