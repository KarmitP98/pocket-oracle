'use strict';
// Identifies this server process and lets browser clients detect a Node watch restart.
const INSTANCE_ID = String(process.pid) + '-' + String(Date.now());

function handleReloadEvents(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 500\ndata: ' + INSTANCE_ID + '\n\n');
  res.on('error', () => {});
}

module.exports = { INSTANCE_ID, handleReloadEvents };
