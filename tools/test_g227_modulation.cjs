const fs = require('node:fs');
const assert = require('node:assert/strict');
const measure = fs.readFileSync('spurious_measure.html','utf8');
const report = fs.readFileSync('tools/common.js','utf8') + fs.readFileSync('spurious_report.html','utf8');
const coeffs = JSON.parse(measure.match(/const G227_COEFFS = (\{[^\n]*\});/)[1]);
assert.deepEqual(Object.keys(coeffs), ['44100','48000']);
for (const c of Object.values(coeffs)) {
  assert.equal(c.iir.num.length, 5);
  assert.equal(c.iir.den.length, 5);
  assert.equal(c.fir.length, 97);
  assert(c.normalization_factor > 1);
}
assert.match(measure,/noise\.connect\(iir\)\.connect\(fir\)\.connect\(normalized\)\.connect\(gain\)/);
assert.match(measure,/coeff\.normalization_factor \/ Math\.SQRT2/);
assert.match(measure,/modTone\.start\(\$\('modSource'\)\.value\)/);
assert.match(measure,/source: r\.kind/);
assert.match(measure,/ITU-T G\.227 疑似音声/);
assert.match(report,/source: \/G\\\.227\/\.test\(I\.spur_modulation/);
assert.match(report,/m\.mod\.source === 'g227' \? 'G\.227 疑似音声'/);
assert(!report.includes('const G227_COEFFS'));
assert(!report.includes('AudioWorkletNode(ctx, \'g227-noise\')'));
assert.match(measure, /data:text\/javascript;charset=utf-8,/);
assert.match(report, /on: \/Hz\|G/);
console.log('G.227 coefficient, modulation and report checks passed');

async function checkAdjustment() {
  const elements = {};
  const get = id => elements[id] ??= {
    validity: {valid: true}, reportValidity: () => true,
    addEventListener(name, fn) { this[name] = fn; }
  };
  let level, stopped = false;
  const tone = {
    gain: () => Number(get('inModGain').value),
    ctx: {currentTime: 1},
    osc: {stop: at => assert.equal(at, 31)},
    level: {setTargetAtTime: v => level = v},
    async start(kind) { assert.equal(kind, 'sine'); },
    async stop() { stopped = true; }
  };
  const src = measure.slice(measure.indexOf('function setupModulation()'), measure.indexOf('function checkSink('));
  new Function('$','modTone','CONFIG','ptt','appStore','log','updateButtons',
    'let busy=false;\n'+src+'\nsetupModulation();')(get,tone,{modulation:{}},{on:false},{getItem(){},setItem(){}},()=>{},()=>{});
  assert.equal(get('modCoupling').value, '電気的接続');
  tone.calibration = {gain:.1};
  get('inModSink').value = 'AIOC';
  get('modCoupling').value = '音響結合';
  get('modCoupling').onchange();
  get('modCoupling').change();
  assert.equal(get('inModSink').value, '');
  assert.equal(tone.calibration, null);
  assert.match(get('couplingHelp').textContent, /内蔵マイク/);
  const button = get('btnDeviation');
  const adjusting = button.onclick();
  await Promise.resolve();
  const input = get('inModGain');
  input.value = '0.123';
  input.input();
  assert.equal(level, .123);
  input.validity.valid = false;
  input.input();
  assert.equal(level, 0);
  await button.onclick();
  await adjusting;
  assert(stopped && !tone.adjusting);
}
checkAdjustment().then(() => console.log('Live tone adjustment checks passed'));

async function checkAutomatic(source, fault) {
  const ui = Object.fromEntries(Object.entries({modCoupling:'音響結合',rxModel:'RSP1B',rspManual:'',rspRef:-30,devBand:'144', inFc144:145, maxDev:5000, devCap:.2,
    modSource:source, inModSink:'audio', inModGain:.15, btnAutoDev:'', btnMonitor:'', devStatus:''}).map(([k,value])=>[k,{value, checkValidity:()=>true}]));
  const monitor = fault === 'monitor';
  if (monitor) {
    ui.rxModel.value = 'RTL-SDR';
    ui.rtlGain = {value:'9.9',checkValidity:()=>true};
  }
  let now = 10000, gain, saved = false, stopped = false;
  const tone = {
    async start(kind, volume) { assert.equal(kind, 'sine'); gain = volume; },
    osc:{stop(){}}, ctx:{currentTime:0}, level:{setTargetAtTime(v){gain=v;}},
    async stop(){ stopped = true; }
  };
  const read = async () => {
    now += 100;
    assert(now < 16000);
    const frame = {at:now, dev:gain*100000, offset:123};
    if (monitor) {
      frame.dev = 3500;
      if (now === 10200) {
        assert.match(ui.devStatus.textContent, /最大偏移の 70.0 %/);
        tone.cancelAuto();
      }
    }
    if (fault === 'overload') frame.error = '入力過大';
    if (!fault && now === 10100) frame.reason = '信号待ち';
    if (!fault && now === 10200) assert.match(ui.devStatus.textContent, /手動送信/);
    if (fault === 'flat') frame.dev = 900;
    if (fault === 'lost' && now > 10100) frame.reason = '信号断';
    if (fault === 'late') frame.at -= 1000;
    if (fault === 'over') frame.dev = 5300;
    return {value:JSON.stringify(frame)+'\n',done:false};
  };
  const fetch = async (_,opts) => {
    assert.equal(opts.headers['X-Frequency-Hz'],'145000000');
    if (monitor) assert.deepEqual(JSON.parse(opts.headers['X-Receiver']), {device:'RTL-SDR',rtl_gain:99});
    return {ok:true,body:{pipeThrough:()=>({getReader:()=>({read})})}};
  };
  const src = measure.slice(measure.indexOf('function receiverOptions('),measure.indexOf('function setupModulation('));
  const run = new Function('$','location','PRESETS','modTone','ptt','log','updateButtons','fetch','Date','document',
    'let busy=false;\n'+src+'\nreturn autoDeviation;')(k=>ui[k],{protocol:'http:',hostname:'127.0.0.1'},
    {'144MHz':{bandMinMHz:144,bandMaxMHz:146}},tone,{on:false},()=>{},()=>{},fetch,class extends Date { static now(){return now;} },{addEventListener(){},removeEventListener(){}});
  await run(()=>saved=true, monitor);
  if (monitor) {
    assert(!saved && !stopped && gain === undefined && now === 10200);
    assert.match(ui.devStatus.textContent, /偏移測定を終了/);
    return;
  }
  assert(stopped && !tone.cancelAuto);
  assert.equal(saved,!fault,ui.devStatus.textContent);
  if (!fault) assert.equal(tone.calibration.coupling, '音響結合');
  if (!fault) assert.match(tone.calibration.note, /3500 Hz.*設定周波数からのずれ 123 Hz/);
  if (fault === 'overload') {
    assert.equal(now, 10100);
    assert.match(ui.devStatus.textContent, /^PTT を離してください．.*入力過大/);
  }
  assert(Math.abs(ui.inModGain.value-(fault ? .15 : source === 'g227' ? .035*Math.sqrt(10) : .035)) < .00002);
}
Promise.all([checkAutomatic('sine'),checkAutomatic('g227'),...['lost','flat','late','over','overload','monitor'].map(f=>checkAutomatic('sine',f))])
  .then(()=>console.log('Automatic deviation checks passed'));

async function checkUnavailableSink() {
  const src = measure.slice(measure.indexOf('const modTone ='), measure.indexOf('function modEnabled()'));
  let closed = false;
  class Context { async close() { closed = true; } }
  const tone = new Function('window', '$', src + '\nreturn modTone;')({AudioContext:Context}, () => ({value:'chosen'}));
  await assert.rejects(tone.start('sine', 0.1), /出力先/);
  assert(closed);
}
checkUnavailableSink();
