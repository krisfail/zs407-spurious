const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
function load(page, names) {
  const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
  const js = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
  const common = fs.readFileSync(path.join(__dirname, 'common.js'), 'utf8');
  return new Function('location', 'appStore', common + '\n' + js + '\nreturn {' + names + '}')({search:''}, {
    start() {},
    async read(dir, name) {
      if (name.endsWith('.csv')) return new Blob([dir.text]);
      throw new DOMException('No image', 'NotFoundError');
    }
  });
}
function csvEntry(text) {
  return { name: 'test.csv', dir: { text } };
}
const app = load('spurious_measure.html', 'parseRsp,effectivePreset,screenPlan,analyze,buildCsv,reportRow,readPath,readFrequency,readIntAtt,safetyCheck,meterReading,formatMHz,measurementConditions,applyExtGain,setDevice:device=>{dev=device}');
const report = load('spurious_report.html', 'buildFromCsv,reportRow,paperCells,paperOriginals');

const inputs = {};
global.document = {getElementById: id => inputs[id]};
function number(id, value) {
  inputs[id] = {value, valueAsNumber:value === '' ? NaN : Number(value), checkValidity:()=>true};
}
inputs.safetyMsg = {};
number('inPower', '5');
number('inCable', '0.25');
number('inAtt', '39.75');
assert.equal(app.readPath().attDb, 39.75);
assert(app.safetyCheck());
for (const loss of ['', '-1', '0', '30']) {
  number('inAtt', loss);
  assert(!app.safetyCheck());
}
number('inPower','0.001');
number('inAtt','0');
assert(app.safetyCheck());
number('inCable','');
assert(!app.safetyCheck());
number('inIntAtt','');
assert(app.readIntAtt().err);
number('inFc144','145.0125');
assert.equal(app.readFrequency('144MHz'), 145012500);
assert.equal(app.formatMHz(145012500), '145.0125');
assert.equal(app.formatMHz(145000001), '145.000001');
number('inFc144','');
assert.equal(app.readFrequency('144MHz'), null);
number('inMeterW144','0');
number('inSwr144','');
assert.deepEqual(app.meterReading('144MHz'), {w:0,swr:null});
inputs.inSwr144.checkValidity = () => false;
assert.throws(()=>app.meterReading('144MHz'), /SWR/);

async function checkCorrection() {
  let offset = 0, rounded = false;
  const commands = [];
  app.setDevice({
    async setRbw() {},
    async send(cmd) {
      commands.push(cmd);
      if (cmd === 'ext_gain') return String(offset);
      if (cmd.startsWith('ext_gain ')) {
        offset = Number(cmd.split(' ')[1]);
        if (rounded) offset = Math.round(offset);
      }
      return '';
    },
    async scan() { return [{v:-100-offset}]; }
  });
  inputs.log = {value:''};
  assert.equal((await app.applyExtGain(39.75)).db,-39.75);
  rounded = true;
  for (const loss of [39.75, 0, 1.5, 101]) {
    assert.equal((await app.applyExtGain(loss)).applied,false);
    assert.equal(offset,0);
  }
  assert(!commands.includes('ext_gain -101'));
}
async function run(band, fc, model='RSP1B') {
  const opts = { screen:true, rsp:true, oobBands:[band] };
  const p = app.effectivePreset(band, opts, fc);
  assert(!app.screenPlan(p,fc).some(s => s.kind === 'oob'));
  assert(app.screenPlan(app.effectivePreset(band,{...opts,rsp:false},fc),fc).some(s => s.kind === 'oob'));
  const lines = ['# source=SDRplay API 3.15 RSP1B,captured_at=2026-12-28T12:00:00+09:00',
    '# carrier_hz='+fc+',carrier_peak_hz='+(fc+125)+',carrier_search_hz=5000,carrier_snr_db=70,carrier_peak_dBFS=-10',
    '# sample_rate_sps=2048000,fft_size=32768,bin_width_hz=62.5,enbw_hz=93.75,window=Hann,peak_sample=0.32',
    'freq_Hz,level_dBFS,relative_dBc'];
  for (let i=-1750;i<=1750;i++) {
    const d = i===0 ? 0 : i===-400 ? -65 : i===100 ? -30 : -90;
    lines.push([fc+125+i*62.5,d-10,d].join(','));
  }
  const source = model === 'RTL-SDR' ? 'librtlsdr RTL-SDR,tuner_gain_db=0' : 'SDRplay API 3.15 ' + model;
  const csv=lines.join('\n').replace('SDRplay API 3.15 RSP1B', source);
  const parse = t => app.parseRsp(t,fc,p.bnHz);
  assert.throws(()=>parse(lines.slice(0,-600).join('\n')));
  assert.throws(()=>parse(lines.filter((_,i)=>i!==900).join('\n')));
  assert.throws(()=>parse(csv.replace('carrier_hz='+fc,'carrier_hz=1')));
  assert.throws(()=>parse(csv.replace('peak_sample=0.32','peak_sample=0.99')));
  assert.throws(()=>parse(csv.replace('enbw_hz=93.75','enbw_hz=101')));
  assert.throws(()=>parse(csv.replace(',-75,-65',',-75,NaN')));
  const rsp=parse(csv);
  assert.equal(rsp.peak.dbc,-65);
  const m={band,opts,fcNominalHz:fc,preset:p,saModel:'ZS405',model:'test',sn:'test',startedAt:new Date(),
    deviceVersion:'test',deviceInfo:'test',intAtt:23,powerW:5,cableDb:0,attDb:40,preCheck:{ok:true,v:-3,c:37,f:fc},
    oobData:[],nearData:[],spurData:[{f:fc,v:-4,range:0},{f:fc+20e6,v:-80,range:0}],rsp};
  const fractional = {...m, attDb:39.75, cableDb:0.25};
  const saved = await report.buildFromCsv(csvEntry(app.buildCsv(fractional,app.analyze(fractional),'test')));
  assert.equal(saved.m.attDb,39.75);
  assert.equal(saved.m.cableDb,0.25);
  assert.equal(saved.a.carrier.c,36);
  assert.match(app.measurementConditions(saved.m).join(' '), /39\.75 dB.*0\.25 dB.*40 dB/);
  const broken=app.buildCsv(fractional,app.analyze(fractional),'test').replace('external_att_dB,39.75','external_att_dB,');
  await assert.rejects(report.buildFromCsv(csvEntry(broken)), /外付け ATT/);
  const near = {...m,preset:app.effectivePreset(band,{...opts,near:true},fc),
    nearData:[{f:fc,v:-3},{f:fc+150000,v:-33}]};
  assert.equal(app.analyze(near).spurOk,false);
  const floor = {...m,baseline:{fcHz:fc,oobData:[],spurData:[{range:0,fRaw:'peak',v:-50}]},
    spurData:[m.spurData[0],{...m.spurData[1],fRaw:'peak'}]};
  assert.equal(app.analyze(floor).spurOk,null);
  const zoom = [{f:fc+20e6,v:-30,range:0}];
  assert.equal(app.analyze({...floor,zoomData:zoom}).spurOk,null);
  assert.equal(app.analyze({...m,zoomData:zoom}).spurOk,true);
  const mismatch = {...m,powerW:1,preCheck:{ok:true,v:-20,c:20,f:fc},rsp:{...rsp,directDbm:20}};
  const uncertain = app.analyze(mismatch);
  assert.equal(uncertain.spurOk,null);
  assert.equal(uncertain.oobOk,null);
  assert(uncertain.levelNote.includes('経路損失'));
  for(const transfer of [true,false]) {
    rsp.transfer=transfer;
    const coupling = band === '144MHz' ? (transfer ? '音響結合' : '電気的接続') : '';
    m.mod={on:true, coupling, source:transfer?'g227':'sine', toneHz:1000};
    const a=app.analyze(m);
    assert.equal(a.carrier.c,36);
    assert.equal(a.oobOk,transfer?true:null);
    assert.equal(a.oobPeak?.c,transfer?-28:undefined);
    const text=app.buildCsv(m,a,'test');
    const back=await report.buildFromCsv(csvEntry(text));
    const row=report.reportRow(back.m,back.a);
    assert.equal(row.oobDbc,'-65.0');
    assert.equal(row.oobDbm,transfer?'-28.0':'');
    assert.equal(row.oobJ,app.reportRow(m,a).oobJ);
    assert(row.note.includes(model + ' 2026-12-28'));
    assert.equal(back.m.mod.coupling,coupling);
    assert.equal(row.mod,app.reportRow(m,a).mod);
    if (coupling) assert(row.mod.includes(coupling));
    else assert.doesNotMatch(row.mod,/音響結合|電気的接続/);
    assert(back.m.mod.on);
    assert.equal(back.m.mod.source,m.mod.source);
    assert(row.mod.includes(transfer?'G.227':'1 kHz'));
  }
  rsp.peak.dbc=-59.99;
  assert.equal(app.analyze(m).oobOk,false);
  rsp.transfer=true;
  assert.equal(app.analyze(m).oobOk,false);
  rsp.peak.dbc=-60;
  assert.equal(app.analyze(m).oobOk,true);
  m.powerW=1;
  m.preCheck={ok:true,v:-10,c:30,f:fc};
  rsp.peak.dbc=-40;
  assert.equal(app.analyze(m).oobOk,true);
  rsp.peak.dbc=-39.99;
  assert.equal(app.analyze(m).oobOk,false);
  rsp.transfer=false;
  assert.equal(app.analyze(m).oobOk,null);
}
Promise.all([checkCorrection(),run('144MHz',145e6),run('430MHz',433e6),run('144MHz',145e6,'RTL-SDR'),run('430MHz',433e6,'RSPduo')]).then(()=>console.log('SDR CSV and report checks passed'));
if (process.argv[2]) {
  const capture = app.parseRsp(fs.readFileSync(process.argv[2], 'utf8'),145e6,40000);
  assert.equal(capture.ref,145e6);
  assert(Math.abs(capture.directDbm-36)<0.01);
  assert.equal(capture.meta.cal_rfgr,'3');
  assert.equal(capture.meta.rfgr,'7');
  const band='144MHz', fc=145e6;
  const preset=app.effectivePreset(band,{screen:true,rsp:true,oobBands:[band]},fc);
  const m={band,fcNominalHz:fc,preset,saModel:'ZS405',model:'test',sn:'test',startedAt:new Date(),
    deviceVersion:'test',deviceInfo:'test',intAtt:23,powerW:5,cableDb:0,attDb:40,preCheck:{ok:true,v:-3,c:37,f:fc},
    oobData:[],nearData:[],spurData:[{f:fc,v:-4,range:0},{f:fc+20e6,v:-80,range:0}],rsp:capture};
  const a=app.analyze(m);
  assert.equal(a.oobOk,null);
  assert(Math.abs(a.oobPeak.c+29)<0.01);
  const text=app.buildCsv(m,a,'test');
  report.buildFromCsv(csvEntry(text)).then(back=>{
    const row=report.reportRow(back.m,back.a);
    assert.equal(row.oobDbm,'-29.0');
    assert(row.note.includes('30 MHz CAL OUT 基準・利得差は API 推定'));
    assert(row.note.includes('参考値'));
  });
  const measured=app.parseRsp(fs.readFileSync(process.argv[3],'utf8'),fc,40000);
  const calibrated = {...m,rsp:measured};
  const result = app.analyze(calibrated);
  assert.equal(result.oobOk,true);
  assert(app.reportRow(calibrated,result).note.includes('30 MHz CAL OUT 基準・利得差は実測'));
  const api=app.parseRsp(fs.readFileSync(process.argv[4],'utf8'),fc,40000);
  assert(Math.abs(api.directDbm-24.48)<0.01);
  assert.equal(app.analyze({...m,rsp:api}).oobOk,null);
  assert.equal(capture.peak.f,144975000);
  assert.equal(capture.peak.dbc,-65);
  assert.equal(capture.rows.find(r=>r.f===capture.ref).dbfs,-12.04);
}

const unit = {num:'1',model:'TX<&',serial:'0007',action:'増設',emission:'F3E',rated:'5'};
const applicant = {kind:'open',postal:'012-3456',family:'試験',given:'太郎',address:'住所',building:'建物'};
const [[opening],[start]] = report.paperCells(applicant,[unit]);
assert.equal(opening.P32,'012');
assert.equal(opening.R178,'F3E');
assert.equal(start.D12,unit.model);
assert(!Object.values(opening).includes(unit.serial));
assert(!Object.values(start).includes(unit.serial));
assert.throws(()=>report.paperCells(applicant,[{...unit,num:'2'}]),/開局時/);
const [[change],[modify]] = report.paperCells({...applicant,kind:'change'},[unit,{...unit,num:'4'},{...unit,num:'7'}]);
assert.equal(change.T109,'住所');
assert.equal(change.M61,'建物');
assert.equal(change.S287,'5');
assert.equal(change.R255,'☑ 増設');
assert.equal(modify.C14,'第（4）送信機');
assert.equal(modify.F15,'☑');
assert.rejects(report.paperOriginals([new Blob(['unrecognized'])]),/原本と異なります/);

for (const kind of ['open','change']) {
  const change = kind==='change', capacity=change?9:10;
  for (const count of [3,4,8,9,10,11,21]) {
    const txs=Array.from({length:count},(_,i)=>({...unit,num:String(change?2*i+4:i+1),model:'TX'+i,rated:String(i+1)}));
    const [apps,requests]=report.paperCells({...applicant,kind},txs);
    assert.equal(apps.length, Math.ceil(count/3));
    assert.equal(requests.length, Math.ceil(count/capacity));
    txs.forEach((tx,i)=>{
      const sheet=apps[Math.floor(i/3)], page=requests[Math.floor(i/capacity)];
      const shift=36*(i%3)+(change?9:0), n=(change?13:12)+i%capacity;
      assert.equal(sheet['F'+(183+shift)],tx.num);
      assert.equal(sheet['S'+(206+shift)],tx.rated);
      assert.equal(page[(change?'J':'D')+n],tx.model);
      if (change || i>=capacity) assert(page['C'+n].includes(tx.num));
      if (change) assert.equal(page['F'+n],'☑');
    });
  }
}
