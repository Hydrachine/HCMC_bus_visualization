(function () {
  'use strict';

  // -- Layer registry --------------------------------------------------------

  const _layers  = new Set();  // layer ids
  const _sources = new Set();  // source ids

  function _addSource(id, spec) {
    if (!map.getSource(id)) { map.addSource(id, spec); _sources.add(id); }
  }
  function _addLayer(spec) {
    if (!map.getLayer(spec.id)) { map.addLayer(spec); _layers.add(spec.id); }
  }
  function _removeTracked() {
    // Chỉ iterate qua những gì mình đã thêm, không scan toàn style
    for (const id of _layers)  { try { map.removeLayer(id);  } catch(_) {} }
    for (const id of _sources) { try { map.removeSource(id); } catch(_) {} }
    _layers.clear();
    _sources.clear();
  }

  // -- Pre-compute heatColor LUT (256 entries) -------------------------------

  const _colorLUT = (() => {
    const stops = [
      [0,   170, 68],
      [170, 255, 0],
      [255, 255, 0],
      [255, 136, 0],
      [255, 0,   0],
    ];
    const lut = new Array(256);
    for (let step = 0; step < 256; step++) {
      const t   = step / 255;
      const seg = t * (stops.length - 1);
      const i   = Math.min(Math.floor(seg), stops.length - 2);
      const f   = seg - i;
      const r   = Math.round(stops[i][0] + f * (stops[i+1][0] - stops[i][0]));
      const g   = Math.round(stops[i][1] + f * (stops[i+1][1] - stops[i][1]));
      const b   = Math.round(stops[i][2] + f * (stops[i+1][2] - stops[i][2]));
      lut[step] = `rgba(${r},${g},${b},0.55)`;
    }
    return lut;
  })();

  function heatColor(t) {
    // t: 0..1 -> O(1) lookup
    return _colorLUT[Math.min(255, Math.round(t * 255))];
  }

  // -- Square bounds (giống index_statistics.js) -----------------------------

  function makeSquareBounds(bounds) {
    const { minX, minY, maxX, maxY } = bounds;
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const cosLat = Math.cos(cy * Math.PI / 180);
    const halfKm = Math.max((maxX - minX) / 2 * cosLat, (maxY - minY) / 2);
    return {
      minX: cx - halfKm / cosLat, maxX: cx + halfKm / cosLat,
      minY: cy - halfKm,          maxY: cy + halfKm
    };
  }

  // -- Datetime formatter ----------------------------------------------------

  function fmtDT(ts) {
    if (!ts || !isFinite(ts)) return '--';
    const d = new Date((ts + 7 * 3600) * 1000);
    const p = n => String(n).padStart(2, '0');
    return `${p(d.getUTCDate())}/${p(d.getUTCMonth()+1)}/${d.getUTCFullYear()} `
         + `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
  }

  // -- Render heatmap --------------------------------------------------------

  let _lastN = -1;  // track n to choose updateData vs addSource

  function renderHeatmap({ n, bounds, grid, cellTimes }) {
    const sqB      = makeSquareBounds(bounds);
    const cellSide = (sqB.maxX - sqB.minX) / n;

    let maxCount = 0;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++)
        if (grid[j][i] > maxCount) maxCount = grid[j][i];
    if (maxCount === 0) { _removeTracked(); return; }

    // Build GeoJSON features
    const features = [];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const count = grid[j][i];
        if (count === 0) continue;
        const x1 = sqB.minX + i * cellSide;
        const y1 = sqB.maxY - j * cellSide;
        const x2 = x1 + cellSide;
        const y2 = y1 - cellSide;
        const t  = count / maxCount;

        const ct    = cellTimes ? cellTimes[j][i] : null;
        const tFrom = ct ? ct[0] : null;
        const tTo   = ct ? ct[1] : null;

        features.push({
          type: 'Feature',
          properties: { count, t, color: heatColor(t), col: i, row: j, tFrom, tTo },
          geometry: {
            type: 'Polygon',
            coordinates: [[ [x1,y1],[x2,y1],[x2,y2],[x1,y2],[x1,y1] ]]
          }
        });
      }
    }

    const geojson = { type: 'FeatureCollection', features };

    if (_lastN === n && map.getSource('heatmap_cells')) {
      map.getSource('heatmap_cells').setData(geojson);
    } else {
      _removeTracked();
      _addSource('heatmap_cells', { type: 'geojson', data: geojson });
      _addLayer({
        id: 'heatmap_fill', type: 'fill', source: 'heatmap_cells',
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 1 }
      });
      _addLayer({
        id: 'heatmap_outline', type: 'line', source: 'heatmap_cells',
        paint: { 'line-color': 'rgba(255,255,255,0.15)', 'line-width': 0.5 }
      });
    }
    _lastN = n;

    const { minX, minY, maxX, maxY } = sqB;
    const bboxGeojson = {
      type: 'Feature',
      geometry: { type: 'Polygon',
        coordinates: [[[minX,maxY],[maxX,maxY],[maxX,minY],[minX,minY],[minX,maxY]]] }
    };
    if (map.getSource('heatmap_bbox')) {
      map.getSource('heatmap_bbox').setData(bboxGeojson);
    } else {
      _addSource('heatmap_bbox', { type: 'geojson', data: bboxGeojson });
      _addLayer({
        id: 'heatmap_bbox', type: 'line', source: 'heatmap_bbox',
        paint: { 'line-color': '#e74c3c', 'line-width': 1.5, 'line-dasharray': [4, 3] }
      });
    }

    map.off('click', 'heatmap_fill', _onCellClick);
    map.on('click',  'heatmap_fill', _onCellClick);
    map.on('mouseenter', 'heatmap_fill', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'heatmap_fill', () => { map.getCanvas().style.cursor = ''; });
  }

  // -- Cell click -> open detail panel + zoom into cell ----------------------

  function _onCellClick(e) {
    const p    = e.features[0].properties;
    const col  = p.col, row = p.row;
    const sqB  = makeSquareBounds({minX:106.356687,minY:10.352538666,
                                   maxX:107.027677,maxY:11.160237});
    const n    = _lastN > 0 ? _lastN : 1;
    const side = (sqB.maxX - sqB.minX) / n;
    _openCellDetail(p, col, row, {
      minX: sqB.minX + col*side,     maxX: sqB.minX + (col+1)*side,
      minY: sqB.maxY - (row+1)*side, maxY: sqB.maxY - row*side,
    });
  }

  // ==========================================================================
  // FUNCTION 1 — Cell Detail Panel (created in parent window, NOT iframe)
  // ==========================================================================

  let _preCellBounds = null;
  let _lastStat      = null;
  let _lastFilteredIds = null;

  function _fmtTS(ts) {
    if (!ts || !isFinite(ts)) return '--';
    const d = new Date((Number(ts) + 7*3600)*1000);
    const p = n => String(n).padStart(2,'0');
    return p(d.getUTCDate())+'/'+p(d.getUTCMonth()+1)+'/'+d.getUTCFullYear()+' '
          +p(d.getUTCHours())+':'+p(d.getUTCMinutes())+':'+p(d.getUTCSeconds());
  }

  function _ensureCellDetailPanel() {
    if (document.getElementById('cellDetailPanel')) return;
    const el = document.createElement('div');
    el.id = 'cellDetailPanel';
    el.style.cssText = [
      'position:fixed','top:10px','right:420px',
      'width:300px','max-height:calc(100vh - 20px)',
      'background:rgba(255,255,255,0.97)',
      'border:1.5px solid #b0c4de','border-radius:10px',
      'box-shadow:0 8px 32px rgba(0,0,0,.2)',
      'display:none','flex-direction:column',
      'font-family:Segoe UI,Arial,sans-serif',
      'font-size:13px','color:#1a1a2e',
      'z-index:9999','overflow:hidden'
    ].join(';');
    el.innerHTML = [
      '<style>',
      '#cellDetailPanel .cdp-hdr{background:#2c3e50;color:#fff;padding:9px 14px;',
      'display:flex;justify-content:space-between;align-items:center;',
      'font-weight:700;font-size:14px;flex-shrink:0}',
      '#cellDetailPanel .cdp-close{background:none;border:none;color:#ccc;',
      'font-size:20px;cursor:pointer;line-height:1;padding:0 2px}',
      '#cellDetailPanel .cdp-close:hover{color:#e74c3c}',
      '#cellDetailPanel .cdp-body{padding:10px 12px;overflow-y:auto;flex:1;',
      'scrollbar-width:thin}',
      '#cellDetailPanel .cdp-sec{margin-bottom:10px}',
      '#cellDetailPanel .cdp-sec-ttl{font-weight:700;font-size:10px;',
      'text-transform:uppercase;letter-spacing:.5px;color:#e74c3c;margin-bottom:5px}',
      '#cellDetailPanel .cdp-row{display:flex;justify-content:space-between;',
      'padding:3px 0;border-bottom:1px solid #f0f4f8;font-size:12px}',
      '#cellDetailPanel .cdp-row:last-child{border-bottom:none}',
      '#cellDetailPanel .cdp-k{color:#7f8c8d}',
      '#cellDetailPanel .cdp-v{font-weight:600;color:#2c3e50;text-align:right;',
      'max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '#cellDetailPanel .cdp-bar-row{display:flex;align-items:center;gap:5px;margin:2px 0;font-size:11px}',
      '#cellDetailPanel .cdp-bar-lbl{min-width:70px;color:#555;overflow:hidden;',
      'text-overflow:ellipsis;white-space:nowrap}',
      '#cellDetailPanel .cdp-bar-track{flex:1;height:9px;background:#eee;border-radius:3px;overflow:hidden}',
      '#cellDetailPanel .cdp-bar-fill{height:100%;background:#e74c3c;border-radius:3px}',
      '#cellDetailPanel .cdp-bar-cnt{min-width:28px;text-align:right;color:#888}',
      '</style>',
      '<div class="cdp-hdr">',
      '<span>Cell Detail</span>',
      '<button class="cdp-close" id="cdpCloseBtn">×</button>',
      '</div>',
      '<div class="cdp-body" id="cellDetailBody"></div>'
    ].join('');
    document.body.appendChild(el);
    document.getElementById('cdpCloseBtn').addEventListener('click', _closeCellDetail);
  }

  function _closeCellDetail() {
    const panel = document.getElementById('cellDetailPanel');
    if (panel) panel.style.display = 'none';
    if (_preCellBounds) {
      map.fitBounds(_preCellBounds, { padding:40, duration:500 });
      _preCellBounds = null;
    }
  }

  function _buildCellContent(props, col, row) {
    if (!_lastStat) return '<div style="padding:12px;color:#888">Chưa có stat data</div>';
    const p2     = _lastStat.part2_detail;
    const fields = _lastStat.meta.fields_detected.filter(f => !['x','y','coord'].includes(f));
    const sqB    = makeSquareBounds({minX:106.356687,minY:10.352538666,
                                     maxX:107.027677,maxY:11.160237});
    const n      = _lastN > 0 ? _lastN : 1;
    const cell   = (sqB.maxX - sqB.minX) / n;
    const cMinX  = sqB.minX + col * cell,   cMaxX = cMinX + cell;
    const cMaxY  = sqB.maxY - row * cell,   cMinY = cMaxY - cell;
    const lngR   = sqB.maxX - sqB.minX,     latR  = sqB.maxY - sqB.minY;

    const coordData = p2.coord?.sorted_keys || {};
    const cellIds   = new Set();
    for (const [nk, ids] of Object.entries(coordData)) {
      if (nk.startsWith('__')) continue;
      const inner = nk.slice(1,-1), sep = inner.indexOf(';');
      const nx = parseFloat(inner.slice(0,sep)), ny = parseFloat(inner.slice(sep+1));
      if (isNaN(nx)||isNaN(ny)) continue;
      const lng = sqB.minX + nx*lngR, lat = sqB.minY + ny*latR;
      if (lng<cMinX||lng>cMaxX||lat<cMinY||lat>cMaxY) continue;
      for (const id of ids)
        if (_lastFilteredIds===null || _lastFilteredIds.has(id)) cellIds.add(id);
    }

    let html = '<div class="cdp-sec">'
      +'<div class="cdp-sec-ttl">Tổng quan</div>'
      +'<div class="cdp-row"><span class="cdp-k">Records</span>'
      +'<span class="cdp-v">'+Number(props.count).toLocaleString()+'</span></div>'
      +'<div class="cdp-row"><span class="cdp-k">Cell (col,row)</span>'
      +'<span class="cdp-v">('+col+', '+row+')</span></div>'
      +'</div>';

    for (const f of fields) {
      const info = p2[f]; if (!info) continue;
      const t    = info.type;
      const lbl  = f.charAt(0).toUpperCase()+f.slice(1).replace(/_/g,' ');
      const data = info.data || info.sorted_keys || {};
      let unrecog = 0;
      for (const [k,ids] of Object.entries(data))
        if (k.startsWith('__')) for (const id of ids) if (cellIds.has(id)) unrecog++;

      html += '<div class="cdp-sec"><div class="cdp-sec-ttl">'+lbl+'</div>';

      if (t==='datetime') {
        let mn=Infinity,mx=-Infinity;
        for (const [k,ids] of Object.entries(data)) {
          if (k.startsWith('__')) continue;
          const [dp,tp='00:00:00'] = k.split(' ');
          const [dd,mm,yyyy]=dp.split('/').map(Number);
          const [hh,mi,ss]=tp.split(':').map(Number);
          const ts=Date.UTC(yyyy,mm-1,dd,hh,mi,ss)/1000-7*3600;
          for (const id of ids) if (cellIds.has(id)){if(ts<mn)mn=ts;if(ts>mx)mx=ts;}
        }
        html+='<div class="cdp-row"><span class="cdp-k">Min</span><span class="cdp-v">'+_fmtTS(isFinite(mn)?mn:null)+'</span></div>'
             +'<div class="cdp-row"><span class="cdp-k">Max</span><span class="cdp-v">'+_fmtTS(isFinite(mx)?mx:null)+'</span></div>'
             +'<div class="cdp-row"><span class="cdp-k">No data (null)</span><span class="cdp-v">'+unrecog+'</span></div>';
      } else if (t==='int'||t==='float') {
        let mn=Infinity,mx=-Infinity;
        for (const [k,ids] of Object.entries(data)){
          if(k.startsWith('__')) continue;
          const v=parseFloat(k); if(isNaN(v)) continue;
          for (const id of ids) if(cellIds.has(id)){if(v<mn)mn=v;if(v>mx)mx=v;}
        }
        html+='<div class="cdp-row"><span class="cdp-k">Min</span><span class="cdp-v">'+(isFinite(mn)?mn:'--')+'</span></div>'
             +'<div class="cdp-row"><span class="cdp-k">Max</span><span class="cdp-v">'+(isFinite(mx)?mx:'--')+'</span></div>'
             +'<div class="cdp-row"><span class="cdp-k">No data (null)</span><span class="cdp-v">'+unrecog+'</span></div>';
      } else if (t==='bool') {
        let yes=0,no=0;
        for (const id of (data['true']||[])) if(cellIds.has(id)) yes++;
        for (const id of (data['false']||[])) if(cellIds.has(id)) no++;
        html+='<div class="cdp-row"><span class="cdp-k">Yes / True</span><span class="cdp-v">'+yes+'</span></div>'
             +'<div class="cdp-row"><span class="cdp-k">No / False</span><span class="cdp-v">'+no+'</span></div>'
             +'<div class="cdp-row"><span class="cdp-k">No data (null)</span><span class="cdp-v">'+unrecog+'</span></div>';
      } else {
        const counts={};
        for (const [k,ids] of Object.entries(data)){
          if(k.startsWith('__')) continue;
          let cnt=0; for (const id of ids) if(cellIds.has(id)) cnt++;
          if(cnt>0) counts[k]=cnt;
        }
        const sorted=Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,12);
        const maxC=sorted[0]?.[1]||1;
        if(sorted.length===0){
          html+='<div class="cdp-row"><span class="cdp-k" style="color:#aaa">No data</span></div>';
        } else {
          for (const [k,cnt] of sorted){
            const pct=Math.round(cnt/maxC*100);
            const lbl2=k.length>12?k.slice(0,12)+'…':k;
            html+='<div class="cdp-bar-row">'
              +'<span class="cdp-bar-lbl" title="'+k+'">'+lbl2+'</span>'
              +'<div class="cdp-bar-track"><div class="cdp-bar-fill" style="width:'+pct+'%"></div></div>'
              +'<span class="cdp-bar-cnt">'+cnt+'</span></div>';
          }
          html+='<div class="cdp-row" style="margin-top:4px"><span class="cdp-k">No data (null)</span>'
               +'<span class="cdp-v">'+unrecog+'</span></div>';
        }
      }
      html += '</div>';
    }
    return html;
  }

  function _openCellDetail(props, col, row, cellBounds) {
    _ensureCellDetailPanel();
    document.getElementById('cellDetailBody').innerHTML = _buildCellContent(props, col, row);
    document.getElementById('cellDetailPanel').style.display = 'flex';
    _preCellBounds = map.getBounds();
    map.fitBounds(
      [[cellBounds.minX,cellBounds.minY],[cellBounds.maxX,cellBounds.maxY]],
      {padding:{top:80,bottom:80,left:80,right:760},duration:500,maxZoom:16}
    );
  }

  // -- Preview grid lines (nChange before applying) --------------------------

  let _previewTimer = null;
  function previewGrid({ n, bounds }) {
    
    const sqB = makeSquareBounds(bounds);
    const { minX, minY, maxX, maxY } = sqB;
    const cW = (maxX - minX) / n;
    const cH = (maxY - minY) / n;

    const lines = [];
    for (let i = 0; i <= n; i++) {
      const x = minX + i * cW;
      lines.push({ type: 'Feature', geometry: { type: 'LineString',
        coordinates: [[x, minY], [x, maxY]] } });
    }
    for (let j = 0; j <= n; j++) {
      const y = minY + j * cH;
      lines.push({ type: 'Feature', geometry: { type: 'LineString',
        coordinates: [[minX, y], [maxX, y]] } });
    }

    const geojson = { type: 'FeatureCollection', features: lines };

    if (map.getSource('heatmap_grid_lines')) {
      map.getSource('heatmap_grid_lines').setData(geojson);
    } else {
      _addSource('heatmap_grid_lines', { type: 'geojson', data: geojson });
      _addLayer({
        id: 'heatmap_grid_lines', type: 'line', source: 'heatmap_grid_lines',
        paint: { 'line-color': 'rgba(44,62,80,0.4)', 'line-width': 0.8,
                 'line-dasharray': [3, 3] }
      });
    }
  }

  // -- Clear all -------------------------------------------------------------

  function clearAll() {
    _removeTracked();
    _lastN = -1;
    _lastStat = null;
    _lastFilteredIds = null;
    map.off('click', 'heatmap_fill', _onCellClick);
    _closeCellDetail();
  }

  // -- Fit bounds + draw bounding rect ---------------------------------------

  function fitBoundsForPanel(bounds) {
    const sqB = makeSquareBounds(bounds);
    const { minX, minY, maxX, maxY } = sqB;
    map.fitBounds([[minX, minY], [maxX, maxY]], {
      padding: { top: 60, bottom: 30, left: 30, right: 340 },
      duration: 500
    });
    map.once('moveend', () => {
      const bboxGeojson = {
        type: 'Feature',
        geometry: { type: 'Polygon',
          coordinates: [[[minX,maxY],[maxX,maxY],[maxX,minY],[minX,minY],[minX,maxY]]] }
      };
      if (map.getSource('heatmap_bbox')) {
        map.getSource('heatmap_bbox').setData(bboxGeojson);
      } else {
        _addSource('heatmap_bbox', { type: 'geojson', data: bboxGeojson });
        _addLayer({
          id: 'heatmap_bbox', type: 'line', source: 'heatmap_bbox',
          paint: { 'line-color': '#e74c3c', 'line-width': 2, 'line-dasharray': [4, 3] }
        });
      }
    });
  }

  // -- Message listener ------------------------------------------------------

  window.addEventListener('message', function (event) {
    const msg = event.data;
    if (!msg) return;

    if (msg === 'closeFilterMode') {
      const frame = document.getElementById('filterModeFrame');
      if (frame) frame.style.display = 'none';
      const btn = document.getElementById('btnFilterMode');
      if (btn) btn.classList.remove('active-btn');
      clearAll();
      return;
    }

    if (typeof msg !== 'object') return;

    switch (msg.type) {
      case 'filterMode_apply':
        if (msg.payload.stat)        _lastStat = msg.payload.stat;
        if ('filteredIds' in msg.payload)
          _lastFilteredIds = msg.payload.filteredIds
            ? new Set(msg.payload.filteredIds) : null;
        renderHeatmap(msg.payload);
        break;

      case 'filterMode_stat':
        _lastStat = msg.payload;
        break;

      case 'filterMode_nChange':
        if (map.getLayer('heatmap_fill'))   map.removeLayer('heatmap_fill');
        if (map.getLayer('heatmap_outline'))map.removeLayer('heatmap_outline');
        if (map.getSource('heatmap_cells')) map.removeSource('heatmap_cells');
        _layers.delete('heatmap_fill');
        _layers.delete('heatmap_outline');
        _sources.delete('heatmap_cells');
        _lastN = -1;
        previewGrid(msg.payload);
        break;

      case 'filterMode_reset':
        clearAll();
        break;
    }
  });

  // -- Public API ------------------------------------------------------------
  
  window.toggleFilterMode = function () {
    const frame = document.getElementById('filterModeFrame');
    if (!frame) return;
    const isVisible = frame.style.display === 'block';
    if (isVisible) {
      frame.style.display = 'none';
      clearAll();
    } else {
      if (window.hideAllFrames) window.hideAllFrames();
      frame.style.display = 'block';
      const BOUNDS = { minX:106.356687, minY:10.352538666,
                       maxX:107.027677, maxY:11.160237 };
      fitBoundsForPanel(BOUNDS);
    }
  };

})();
