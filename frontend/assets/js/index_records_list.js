const isNode = typeof window === 'undefined';

if (isNode) {
  const fs = require('fs');
  const path = require('path');

  const root = path.resolve(__dirname);
  const samplePath = path.join(root, '..', '..', '..', 'mapdata', 'sample.json');
  const outputPath = path.join(root, '..', '..', 'index_records_list.html');

  console.log('Đang xử lý data records...');

  let data;
  try {
    const raw = fs.readFileSync(samplePath, 'utf8');
    data = JSON.parse(raw);
  } catch (error) {
    console.error('Lỗi đọc sample.json:', error.message);
    process.exit(1);
  }

  const records = data.filter(record => record.msgType === 'MsgType_BusWayPoint');
  const RECORDS_PER_PAGE = 100;
  const totalPages = Math.ceil(records.length / RECORDS_PER_PAGE);

  // Generate pagination HTML function with dynamic range
  const generatePaginationHTML = (currentPage, totalPages) => {
    let paginationHTML = '';
    
    if (totalPages <= 11) {
      for (let i = 1; i <= totalPages; i++) {
        const activeClass = i === currentPage ? 'active' : '';
        paginationHTML += `<button class="page-btn ${activeClass}" data-page="${i}" onclick="goToPage(${i})">${i}</button>`;
      }
    } else {
      let rangeStart = Math.max(2, currentPage - 2);
      let rangeEnd = Math.min(totalPages - 1, rangeStart + 4);
      
      if (rangeEnd === totalPages - 1) {
        rangeStart = Math.max(2, rangeEnd - 4);
      }
      
      const activeClass1 = currentPage === 1 ? 'active' : '';
      paginationHTML += `<button class="page-btn ${activeClass1}" data-page="1" onclick="goToPage(1)">1</button>`;
      
      if (rangeStart > 2) {
        paginationHTML += `<button class="page-btn disabled" disabled>...</button>`;
      }
      
      for (let i = rangeStart; i <= rangeEnd; i++) {
        const activeClass = i === currentPage ? 'active' : '';
        paginationHTML += `<button class="page-btn ${activeClass}" data-page="${i}" onclick="goToPage(${i})">${i}</button>`;
      }
      
      if (rangeEnd < totalPages - 1) {
        paginationHTML += `<button class="page-btn disabled" disabled>...</button>`;
      }
      
      const activeClassLast = currentPage === totalPages ? 'active' : '';
      paginationHTML += `<button class="page-btn ${activeClassLast}" data-page="${totalPages}" onclick="goToPage(${totalPages})">${totalPages}</button>`;
    }
    
    return paginationHTML;
  };

  // Build page data structure with 100 records per page
  const pagesData = [];
  for (let page = 1; page <= totalPages; page++) {
    const startIdx = (page - 1) * RECORDS_PER_PAGE;
    const endIdx = Math.min(startIdx + RECORDS_PER_PAGE, records.length);
    const pageRecords = records.slice(startIdx, endIdx);
    
    pagesData.push(pageRecords);
  }

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Records Overlay</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Arial; padding: 20px; background: rgba(255,255,255,0.97); margin: 0; }
    .header-title { font-size: 18px; font-weight: bold; margin-bottom: 15px; }
    .header-info { background: #e3f2fd; padding: 10px 15px; border-radius: 5px; border-left: 4px solid #2196F3; margin-bottom: 15px; font-size: 15px; }
    .header-info strong { color: #d32f2f; }
    #recordsList { max-height: 72vh; overflow-y: auto; display: grid; grid-template-columns: 1fr; gap: 10px; margin-bottom: 20px; }
    .record-item { padding: 10px; border: 1px solid #ddd; border-radius: 5px; background: #fff; font-size: 15px; line-height: 1.3; }
    .record-item strong { font-weight: bold; }
    #closeBtn { position: fixed; top: 10px; right: 10px; z-index: 10; padding: 8px 15px; background: #ff0000; color: #fff; border: none; border-radius: 6px; font-size: 14px; font-weight: 600; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,0.1); transition: 0.2s;}
    .pagination { text-align: center; padding: 10px; border-top: 1px solid #ddd; }
    .page-btn { padding: 6px 10px; margin: 2px; border: 1px solid #ccc; border-radius: 3px; background: #fff; cursor: pointer; }
    .page-btn.active { background: #007bff; color: white; }
    .page-btn.disabled { cursor: not-allowed; opacity: 0.6; }
    .page-btn:hover:not(.disabled) { background: #e9ecef; }
    
    @media (min-width: 1400px) {
      #recordsList { grid-template-columns: 1fr 1fr; }
    }
    
    @media (max-width: 840px) {
      #recordsList { grid-template-columns: 1fr !important; }
    }
  </style>
</head>
<body>
  <button id="closeBtn" onclick="closeFrame()">Close</button>
  <div id="filter-banner" style="display:none;background:#fff3cd;border-left:4px solid #f0a500;padding:7px 14px;font-size:13px;font-weight:600;color:#856404;margin-bottom:8px"></div>
  <script>
    const pagesData = ${JSON.stringify(pagesData)};
    const totalRecords = ${records.length};
    const totalPages = ${totalPages};
    const recordsPerPage = 100;
    let currentPage = 1;

    // -- Feature 2: filter records list by filteredIds from filterMode --
    let _filteredIds = null;

    window.addEventListener('message', function(e) {
      if (!e.data || typeof e.data !== 'object') return;
      if (e.data.type === 'filterMode_recordsUpdate') {
        var ids = e.data.payload && e.data.payload.filteredIds;
        _filteredIds = ids ? new Set(ids) : null;
        var banner = document.getElementById('filter-banner');
        if (_filteredIds) {
          banner.textContent = 'Filter mode: ' + _filteredIds.size.toLocaleString()
            + ' / ' + totalRecords.toLocaleString() + ' records';
          banner.style.display = 'block';
        } else {
          banner.textContent = '';
          banner.style.display = 'none';
        }
        goToPage(1);
      }
    });

    function getActiveRecords() {
      if (!_filteredIds) return null;
      var all = pagesData.flat();
      return all.filter(function(_, i) { return _filteredIds.has(i + 1); });
    }

    function getActiveTotalPages() {
      var active = getActiveRecords();
      if (!active) return totalPages;
      return Math.max(1, Math.ceil(active.length / recordsPerPage));
    }

    function closeFrame() {
      window.parent.postMessage("closeRecords", "*");
    }
    
    function updateHeader(pageNum) {
      var active = getActiveRecords();
      var total  = active ? active.length : totalRecords;
      var startRecord = (pageNum - 1) * recordsPerPage + 1;
      var endRecord   = Math.min(pageNum * recordsPerPage, total);
      var headerDiv   = document.getElementById('header-info');
      headerDiv.innerHTML = 'Record <strong>' + startRecord + '</strong> đến Record <strong>'
        + endRecord + '</strong> (Tổng cộng: <strong>' + total + '</strong> Records)';
    }
    
    function renderRecords(pageNum) {
      var recordsList = document.getElementById('recordsList');
      var active   = getActiveRecords();
      var startIdx = (pageNum - 1) * recordsPerPage;
      var pageRecords = active
        ? active.slice(startIdx, startIdx + recordsPerPage)
        : pagesData[pageNum - 1];

      if (!pageRecords || pageRecords.length === 0) {
        recordsList.innerHTML = '<p style="padding:20px;color:#888;text-align:center">No records found</p>';
        return;
      }
      var html = '';
      pageRecords.forEach(function(record, index) {
        var point = record.msgBusWayPoint || record || {};
        var recordNumber = startIdx + index + 1;
        var uid = 'rec_' + pageNum + '_' + index;
        html += '<div class="record-item">';
        html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">';
        html += '<strong>Record ' + recordNumber + '</strong>';
        html += '<button onclick="toggleRecord(' + "'" + uid + "'" + ')" id="btn_' + uid + '" '
          + 'style="background:none;border:1px solid #ccc;border-radius:4px;padding:2px 8px;'
          + 'cursor:pointer;font-size:11px;color:#666">&#9660; Hide</button>';
        html += '</div>';
        html += '<div id="' + uid + '">';
        html += '<strong>Tọa độ:</strong> ' + (point.y || '--') + ', ' + (point.x || '--') + '<br>';
        html += '<strong>Xe:</strong> ' + (point.vehicle || '--') + '<br>';
        html += '<strong>Tài xế:</strong> ' + (point.driver || '--') + '<br>';
        html += '<strong>Tốc độ:</strong> ' + (point.speed || '--') + ' km/h<br>';
        html += '<strong>Hướng:</strong> ' + (point.heading || '--') + '°<br>';
        html += '<strong>Thời gian:</strong> ' + (point.datetime ? new Date(point.datetime * 1000).toLocaleString() : '--') + '<br>';
        html += '<strong>Động cơ:</strong> ' + (point.ignition == null ? '--' : (point.ignition ? 'Bật' : 'Tắt')) + '<br>';
        html += '<strong>Điều hòa:</strong> ' + (point.aircon == null ? '--' : (point.aircon ? 'Bật' : 'Tắt')) + '<br>';
        html += '<strong>Cửa lên:</strong> ' + (point.door_up == null ? '--' : (point.door_up ? 'Mở' : 'Đóng')) + '<br>';
        html += '<strong>Cửa xuống:</strong> ' + (point.door_down == null ? '--' : (point.door_down ? 'Mở' : 'Đóng')) + '<br>';
        html += '<strong>Đang làm việc:</strong> ' + (point.working == null ? '--' : (point.working ? 'Có' : 'Không'));
        html += '</div></div>';
      });
      recordsList.innerHTML = html;
    }

    function toggleRecord(uid) {
      var body = document.getElementById(uid);
      var btn  = document.getElementById('btn_' + uid);
      if (!body || !btn) return;
      var hidden = body.style.display === 'none';
      body.style.display = hidden ? '' : 'none';
      btn.innerHTML = hidden ? '&#9660; Hide' : '&#9658; Show';
    }
    
    function regeneratePagination(pageNum) {
      const paginationDiv = document.querySelector(".pagination");
      paginationDiv.innerHTML = getPaginationHTML(pageNum);
    }
    
    function getPaginationHTML(currentPage) {
      var tp   = getActiveTotalPages();
      var html = '';
      if (tp <= 11) {
        for (var i = 1; i <= tp; i++) {
          var ac = i === currentPage ? 'active' : '';
          html += '<button class="page-btn ' + ac + '" onclick="goToPage(' + i + ')">' + i + '</button>';
        }
      } else {
        var rs = Math.max(2, currentPage - 2);
        var re = Math.min(tp - 1, rs + 4);
        if (re === tp - 1) rs = Math.max(2, re - 4);
        var ac1 = currentPage === 1 ? 'active' : '';
        html += '<button class="page-btn ' + ac1 + '" onclick="goToPage(1)">1</button>';
        if (rs > 2) html += '<button class="page-btn disabled" disabled>...</button>';
        for (var j = rs; j <= re; j++) {
          var acj = j === currentPage ? 'active' : '';
          html += '<button class="page-btn ' + acj + '" onclick="goToPage(' + j + ')">' + j + '</button>';
        }
        if (re < tp - 1) html += '<button class="page-btn disabled" disabled>...</button>';
        var acl = currentPage === tp ? 'active' : '';
        html += '<button class="page-btn ' + acl + '" onclick="goToPage(' + tp + ')">' + tp + '</button>';
      }
      return html;
    }
    
    function goToPage(pageNum) {
      var tp = getActiveTotalPages();
      if (pageNum < 1) pageNum = 1;
      if (pageNum > tp) pageNum = tp;
      currentPage = pageNum;
      renderRecords(pageNum);
      updateHeader(pageNum);
      regeneratePagination(pageNum);
    }
    
    document.addEventListener('DOMContentLoaded', function() {
      goToPage(1);
    });
  </script>
  <div class="header-title">Bus GPS Demo</div>
  <div id="header-info" class="header-info"></div>
  <div id="recordsList"></div>
  <div class="pagination"></div>
</body>
</html>`;

  fs.writeFileSync(outputPath, html, 'utf8');
  console.log(`Đã cập nhật data records: ${records.length} records, ${totalPages} trang viết vào ${outputPath}`);
  process.exit(0);
}

function loadBusRecords() {
  fetch('http://0.0.0.0:6767/data/sample.json')
    .then(response => response.json())
    .then(data => {
      // no-op in browser context when loading the overlay
    })
    .catch(error => console.error('Lỗi tải records:', error));
}