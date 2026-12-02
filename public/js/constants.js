/* Fixed thresholds and lookup tables. */
var STALE_MS=180000, AGY_STALE_MS=360000, H5=5*3600e3, H7=7*86400e3, IDLE_SEC=120;
var MEDIA_APPS={spotify:1,applemusic:1,music:1,itunes:1,vlc:1,wmplayer:1,musicbee:1,foobar2000:1,mpv:1,'microsoft.media.player':1};
var PROVIDERS={claude:'Claude Code',codex:'Codex',antigravity:'Antigravity'};
var SWITCH_HOLD_MS=2000; // a new candidate app must stay in front this long before the screen switches (poll-rate independent)
var BROWSERS={chrome:1,msedge:1,firefox:1,brave:1,opera:1,vivaldi:1,arc:1};
