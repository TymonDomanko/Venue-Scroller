/* Site-wide settings for this copy of Venue Scroller.
   sharedProxy: the address of the shared data worker (proxy/worker.js) that every venue uses
   by default for live UV and air quality. A venue can use its own instead under Venue & data. */
window.VS_CONFIG = {
  sharedProxy: 'https://venue-scroller-data.tdomanko.workers.dev'   // e.g. 'https://venue-scroller-data.yourname.workers.dev'
};
