const isNode = typeof window === 'undefined';

if (isNode) {
  const fs = require('fs');
  const path = require('path');

  const samplePath = path.join(__dirname, '..', 'mapdata', 'sample.json');
  const outputPath = path.join(__dirname, 'index_records_nodes.html');

  const data = JSON.parse(fs.readFileSync(samplePath, 'utf8'));

  const records = data.filter(r => r.msgType === 'MsgType_BusWayPoint');

  const itemsHtml = records.map((r, i) => {
    const p = r.msgBusWayPoint || {};

    return `
      <div class="node-item">
        Record ${i + 1}: ${p.x}, ${p.y}
      </div>
    `;
  }).join("");

  const html = `
  <html>
  <body>
    <button onclick="parent.toggleNodes()">Close</button>
    <h2>Records Nodes (${records.length})</h2>
    ${itemsHtml}
  </body>
  </html>
  `;

  fs.writeFileSync(outputPath, html);
}