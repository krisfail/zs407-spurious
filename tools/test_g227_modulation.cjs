const fs = require('node:fs');
const assert = require('node:assert/strict');
const measure = fs.readFileSync('spurious_measure.html','utf8');
const report = fs.readFileSync('spurious_report.html','utf8');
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
