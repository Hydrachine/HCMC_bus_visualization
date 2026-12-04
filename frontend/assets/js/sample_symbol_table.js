'use strict';
const fs   = require('fs');
const path = require('path');

const ROOT        = path.resolve(__dirname, '..', '..', '..');
const INPUT_PATH  = path.join(ROOT, 'mapdata', 'sample.json');
const WARDS_PATH  = path.join(ROOT, 'mapdata', 'files', 'hcmc_wards.geojson');
const OUTPUT_PATH = path.join(ROOT, 'mapdata', 'sample_symbol_table.json');

const NULL_VALUE    = '__null__';
const OUTSIDE_HCM   = '__outside_HCM__';
const COORD_OUTSIDE = '__outside_filter_area__';
const TZ_OFFSET_SEC = 7 * 3600;
const RESERVOIR_SIZE = 1000;  // [2]

function fmtDT(unixSec) {
  const d = new Date((unixSec + TZ_OFFSET_SEC) * 1000);
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth()+1)}/${d.getUTCFullYear()} `
       + `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

function parseFormattedDT(s) {
  const [dp, tp = '00:00:00'] = s.split(' ');
  const [dd,mm,yyyy] = dp.split('/').map(Number);
  const [hh,mi,ss]   = tp.split(':').map(Number);
  return Date.UTC(yyyy, mm-1, dd, hh, mi, ss);
}

function nowHCM() { return fmtDT(Date.now() / 1000); }

const RAW_BOUNDS = {minX:106.356687,minY:10.352538666,maxX:107.027677,maxY:11.160237};
function makeSquareBounds(b) {
  const cx=(b.minX+b.maxX)/2, cy=(b.minY+b.maxY)/2;
  const c = Math.cos(cy*Math.PI/180);
  const hk = Math.max((b.maxX-b.minX)/2*c, (b.maxY-b.minY)/2);
  return {minX:cx-hk/c, maxX:cx+hk/c, minY:cy-hk, maxY:cy+hk};
}
const SQ = makeSquareBounds(RAW_BOUNDS);

function classify(field, first) {
  if (field==='x') return 'coord_x';
  if (field==='y') return 'coord_y';
  if (field==='datetime') return 'datetime';
  if (first===null||first===undefined) return 'unknown';
  if (typeof first==='boolean') return 'bool';
  if (typeof first==='number')  return Number.isInteger(first)?'int':'float';
  return 'str';
}

// -- Ward index --------------------------------------------------------------

function rayCast(px, py, ring) {
  let inside=false, n=ring.length, j=n-1;
  for (let i=0;i<n;i++) {
    const [xi,yi]=ring[i],[xj,yj]=ring[j];
    if ((yi>py)!==(yj>py) && px<(xj-xi)*(py-yi)/(yj-yi)+xi) inside=!inside;
    j=i;
  }
  return inside;
}

function buildWardIndex(features) {
  return features.map(feat=>{
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    const polys = feat.geometry.type==='Polygon'
      ? [feat.geometry.coordinates]
      : feat.geometry.coordinates;
    for (const poly of polys)
      for (const [x,y] of poly[0]) {
        if(x<minX) minX=x; if(x>maxX) maxX=x;
        if(y<minY) minY=y; if(y>maxY) maxY=y;
      }
    return {feat, polys, minX, minY, maxX, maxY};
  });
}

function findWard(lng, lat, wardIndex) {
  for (const {feat,polys,minX,minY,maxX,maxY} of wardIndex) {
    if(lng<minX||lng>maxX||lat<minY||lat>maxY) continue;
    if(polys.some(p=>rayCast(lng,lat,p[0]))) return feat.properties.name||OUTSIDE_HCM;
  }
  return OUTSIDE_HCM;
}

function normCoordStr(xv, yv) {
  if(xv==null||yv==null) return NULL_VALUE;
  if(xv<SQ.minX||xv>SQ.maxX||yv<SQ.minY||yv>SQ.maxY) return COORD_OUTSIDE;
  return `(${(xv-SQ.minX)/(SQ.maxX-SQ.minX)}; ${(yv-SQ.minY)/(SQ.maxY-SQ.minY)})`;
}

// -- Reservoir sampling accumulator ------------------------------------------

class FieldAcc {
  constructor() {
    this.count     = 0;
    this.nullCount = 0;
    this.total     = 0;
    this.mn        = Infinity;
    this.mx        = -Infinity;
    this.seen      = new Set();
    this.reservoir = [];
    this._rsvN     = 0;
  }
  add(v, numVal) {
    this._rsvN++;
    if (v === null || v === undefined) { this.nullCount++; return; }
    this.seen.add(String(v));
    if (numVal === null || numVal === undefined) return;
    this.count++;
    this.total += numVal;
    if (numVal < this.mn) this.mn = numVal;
    if (numVal > this.mx) this.mx = numVal;
    // Knuth Algorithm R
    if (this.reservoir.length < RESERVOIR_SIZE) {
      this.reservoir.push(numVal);
    } else {
      const j = Math.floor(Math.random() * this._rsvN);
      if (j < RESERVOIR_SIZE) this.reservoir[j] = numVal;
    }
  }
  medianEstimate() {
    if (!this.reservoir.length) return null;
    const s = [...this.reservoir].sort((a,b)=>a-b);
    const mid = s.length >> 1;
    return s.length & 1 ? s[mid] : (s[mid-1]+s[mid])/2;
  }
}

// -- Load --------------------------------------------------------------------

const t0 = Date.now();
console.log(`  Đọc ${INPUT_PATH}`);
const raw     = JSON.parse(fs.readFileSync(INPUT_PATH, 'utf8'));
const records = raw.filter(r=>r.msgType==='MsgType_BusWayPoint').map(r=>r.msgBusWayPoint);
const N       = records.length;
console.log(`  Tổng records: ${N}`);

console.log(`  Đọc ${WARDS_PATH}`);
const wardFeatures = JSON.parse(fs.readFileSync(WARDS_PATH, 'utf8')).features;
const wardIndex    = buildWardIndex(wardFeatures);

// -- Discover fields ---------------------------------------------------------

const allFields = [], seenF = new Set();
for (const rec of records)
  for (const k of Object.keys(rec))
    if (!seenF.has(k)) { allFields.push(k); seenF.add(k); }
console.log(`  Fields: ${allFields.join(', ')}`);

// -- First-non-null per field (for classify) ---------------------------------

const firstNN = Object.fromEntries(allFields.map(f=>[f,null]));
for (const rec of records)
  for (const f of allFields)
    if (firstNN[f]===null && rec[f]!==undefined && rec[f]!==null) firstNN[f]=rec[f];

const ftypes = Object.fromEntries(allFields.map(f=>[f, classify(f, firstNN[f])]));

// -- Datetime range (quick pass) ---------------------------------------------

let tsMinG=Infinity, tsMaxG=-Infinity;
const dtParsed = new Array(N);
for (let i=0;i<N;i++) {
  const v = records[i].datetime;
  const ts = v!=null ? Number(v) : null;
  dtParsed[i] = ts;
  if(ts!=null){ if(ts<tsMinG)tsMinG=ts; if(ts>tsMaxG)tsMaxG=ts; }
}
if(tsMinG===Infinity){tsMinG=0;tsMaxG=1;}

// -- Numeric ranges (quick pass, O(N×F) but cheap comparisons) ---------------

const numRange = {};
for (const f of allFields) {
  const ft=ftypes[f];
  if(['int','float','bool','coord_x','coord_y'].includes(ft))
    numRange[f]=[Infinity,-Infinity];
}
for (const rec of records) {
  for (const f of allFields) {
    if(!numRange[f]) continue;
    const v=rec[f]; if(v==null) continue;
    const nv = typeof v==='boolean'?(v?1:0):Number(v);
    if(nv<numRange[f][0]) numRange[f][0]=nv;
    if(nv>numRange[f][1]) numRange[f][1]=nv;
  }
}

// -- Single pass: build everything simultaneously ----------------------------

console.log('  Single-pass: ward + coord + inverted index + accumulators...');
const t1 = Date.now();

const accs    = Object.fromEntries(allFields.map(f=>[f, new FieldAcc()]));
const coordIdx = {};     // norm_coord -> [ids]
const dtIdx    = {};     // fmtDT -> [ids]
const keyIdx   = {};     // field -> { key -> [ids] }
for (const f of allFields)
  if (!['x','y','datetime'].includes(f)) keyIdx[f] = {};

for (let i=0; i<N; i++) {
  const rec = records[i];
  const rid = i + 1;

  // Ward + coord
  const xv = rec.x ?? null, yv = rec.y ?? null;
  const coordKey = normCoordStr(xv, yv);
  if (!coordIdx[coordKey]) coordIdx[coordKey]=[];
  coordIdx[coordKey].push(rid);

  // Datetime
  const vdt = dtParsed[i];
  const dtKey = vdt!=null ? fmtDT(vdt) : NULL_VALUE;
  if (!dtIdx[dtKey]) dtIdx[dtKey]=[];
  dtIdx[dtKey].push(rid);
  accs['datetime']?.add(rec.datetime, vdt);

  // All other fields
  for (const f of allFields) {
    if (['x','y','datetime'].includes(f)) continue;
    const v  = rec[f] ?? null;
    const ft = ftypes[f];

    // Inverted index key
    let k;
    if (ft==='bool') k = v===null ? NULL_VALUE : (v?'true':'false');
    else             k = v===null ? NULL_VALUE : String(v);

    const fi = keyIdx[f];
    if (!fi[k]) fi[k]=[];
    fi[k].push(rid);

    // Accumulator
    let numVal = null;
    if (v!==null) {
      if (ft==='int'||ft==='float') numVal=Number(v);
      else if (ft==='bool') numVal = v?1:0;
    }
    accs[f].add(v, numVal);
  }

  if (i%50000===0 && i>0) console.log(`    ${i.toLocaleString()} / ${N.toLocaleString()}...`);
}
console.log(`  Single-pass xong: ${Date.now()-t1}ms`);

// -- Part1: from accumulators ------------------------------------------------
function buildPart1Entry(f, ft, acc) {
  const unique = acc.seen.size + (acc.nullCount>0?1:0);
  const base   = {type:ft, unique};
  if (['str','unknown','coord_x','coord_y'].includes(ft)) return base;
  if (acc.count===0) return {...base, min:'--',max:'--',mean:'--',median:'--'};
  const mn=acc.mn, mx=acc.mx, avg=acc.total/acc.count, med=acc.medianEstimate();
  if (ft==='datetime')
    return {...base, min:fmtDT(mn), max:fmtDT(mx), mean:fmtDT(avg), median:fmtDT(med??avg)};
  return {...base, min:mn, max:mx, mean:avg, median:med};
}

const part1 = {};
for (const f of allFields) part1[f] = buildPart1Entry(f, ftypes[f], accs[f]);

// -- Part2: sort + assemble inverted indexes ---------------------------------

const part2 = {};

// Coord
const sortedCoordKeys = Object.keys(coordIdx).sort((a,b)=>{
  if(a===NULL_VALUE||a===COORD_OUTSIDE) return 1;
  if(b===NULL_VALUE||b===COORD_OUTSIDE) return -1;
  return a.localeCompare(b);
});
part2.coord = {
  type:'coord',
  note:'(norm_lng; norm_lat) - (0;0)=SW, (1;1)=NE',
  square_bounds:{minX:SQ.minX,maxX:SQ.maxX,minY:SQ.minY,maxY:SQ.maxY},
  sorted_keys: Object.fromEntries(sortedCoordKeys.map(k=>[k, coordIdx[k]])),
};

// Datetime
const sortedDtKeys = Object.keys(dtIdx)
  .filter(k=>!k.startsWith('__'))
  .sort((a,b)=>parseFormattedDT(a)-parseFormattedDT(b));
const nullDtKeys = Object.keys(dtIdx).filter(k=>k.startsWith('__'));
part2.datetime = {
  type:'datetime',
  note:'format: DD/MM/YYYY HH:MM:SS (UTC+7)',
  sorted_keys: Object.fromEntries([...sortedDtKeys,...nullDtKeys].map(k=>[k,dtIdx[k]])),
};

// Other fields
function sortOtherKeys(keys) {
  return [...keys].sort((a,b)=>{
    if(a===NULL_VALUE||a===OUTSIDE_HCM) return 1;
    if(b===NULL_VALUE||b===OUTSIDE_HCM) return -1;
    const na=parseFloat(a), nb=parseFloat(b);
    if(!isNaN(na)&&!isNaN(nb)) return na-nb;
    return a.localeCompare(b);
  });
}

for (const f of allFields) {
  if(['x','y','datetime'].includes(f)) continue;
  const ft  = ftypes[f];
  const idx = keyIdx[f];
  const sorted = sortOtherKeys(Object.keys(idx));
  const [vmin,vmax] = numRange[f]||[null,null];
  const entry = { type:ft, data: Object.fromEntries(sorted.map(k=>[k,idx[k]])) };
  if((ft==='int'||ft==='float') && vmin!=null && isFinite(vmin))
    entry.note = `min=${vmin}, max=${vmax}`;
  part2[f] = entry;
}

// -- Write JSON - streaming to avoid OOM if the buffer is too large ----------

console.log('  Ghi JSON...');
const t2 = Date.now();

const output = {
  meta: {
    total_records: N, fields_detected: allFields,
    generated_at: nowHCM(), source:'sample.json', wards_source:'hcmc_wards.geojson',
  },
  part1_summary: part1,
  part2_detail:  part2,
};

// For big files, use stream write in chunk instead of JSON.stringify into 1 string
const CHUNK = 65536;  // 64KB per write
const jsonStr = JSON.stringify(output);  // Call but write in chunk
const fd = fs.openSync(OUTPUT_PATH, 'w');
let pos = 0;
while (pos < jsonStr.length) {
  const chunk = jsonStr.slice(pos, pos + CHUNK);
  fs.writeSync(fd, chunk);
  pos += CHUNK;
}
fs.closeSync(fd);

console.log(`  Ghi JSON xong: ${Date.now()-t2}ms`);
console.log(`  ✓ Ghi xong: ${OUTPUT_PATH}`);
console.log(`  part1: ${Object.keys(part1).length} fields | part2: ${Object.keys(part2).length} groups`);
console.log(`  TOTAL: ${Date.now()-t0}ms`);
