const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
function load(page, names) {
  const html = fs.readFileSync(path.join(__dirname, '..', page), 'utf8');
  const js = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
  return new Function('location', js.replace(/^(init|rpInit)\(\);/gm, '') + '\nreturn {' + names + '}')({search:''});
}
const app = load('spurious_measure.html', 'parseRsp,effectivePreset,screenPlan,analyze,buildCsv,reportRow');
const report = load('spurious_report.html', 'buildFromCsv,reportRow');

async function run(band, fc) {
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
  const csv=lines.join('\n');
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
  for(const transfer of [true,false]) {
    rsp.transfer=transfer;
    m.mod={on:true, source:transfer?'g227':'sine', toneHz:1000};
    const a=app.analyze(m);
    assert.equal(a.carrier.c,36);
    assert.equal(a.oobOk,transfer?true:null);
    assert.equal(a.oobPeak?.c,transfer?-28:undefined);
    const text=app.buildCsv(m,a,'test');
    const back=await report.buildFromCsv({name:'test.csv',handle:{getFile:()=>({text:()=>text})}});
    const row=report.reportRow(back.m,back.a);
    assert.equal(row.oobDbc,'-65.0');
    assert.equal(row.oobDbm,transfer?'-28.0':'');
    assert.equal(row.oobJ,app.reportRow(m,a).oobJ);
    assert(row.note.includes('RSP1B'));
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
Promise.all([run('144MHz',145e6),run('430MHz',433e6)]).then(()=>console.log('RSP1B CSV and report checks passed'));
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
  report.buildFromCsv({name:'test.csv',handle:{getFile:()=>({text:()=>text})}}).then(back=>{
    const row=report.reportRow(back.m,back.a);
    assert.equal(row.oobDbm,'-29.0');
    assert(row.note.includes('直接校正'));
    assert(row.note.includes('参考値'));
  });
  const measured=app.parseRsp(fs.readFileSync(process.argv[3],'utf8'),fc,40000);
  assert.equal(app.analyze({...m,rsp:measured}).oobOk,true);
  const api=app.parseRsp(fs.readFileSync(process.argv[4],'utf8'),fc,40000);
  assert(Math.abs(api.directDbm-24.48)<0.01);
  assert.equal(app.analyze({...m,rsp:api}).oobOk,null);
  assert.equal(capture.peak.f,144975000);
  assert.equal(capture.peak.dbc,-65);
  assert.equal(capture.rows.find(r=>r.f===capture.ref).dbfs,-12.04);
}
