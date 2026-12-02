/* Reload served pages when Node's local watch process starts a new server instance. */
(function () {
  if (!/^https?:$/.test(location.protocol) || new URLSearchParams(location.search).has('demo')) return;
  var expected = window.__PANEL_SERVER_INSTANCE__;
  var events = new EventSource('/__reload');
  events.onmessage = function (event) {
    if (expected && event.data !== expected) location.reload();
  };
})();
