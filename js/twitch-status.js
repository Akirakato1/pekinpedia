const twitchLink = document.querySelector('#twitch-link');
const liveDot = twitchLink.querySelector('.twitch-live-dot');
const statusUrl = 'https://decapi.me/twitch/viewercount/pekinwoof';
const refreshInterval = 60_000;
let lastCheck = -Infinity;

async function refreshTwitchStatus() {
  if (document.hidden || performance.now() - lastCheck < refreshInterval) return;
  lastCheck = performance.now();

  let isLive = false;
  try {
    const response = await fetch(statusUrl, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(7000),
    });
    // DecAPI returns a viewer count only for a live stream.
    isLive = response.ok && /^\d+$/.test((await response.text()).trim());
  } catch {
    // Keep the channel link available when the status request fails.
  }

  liveDot.hidden = !isLive;
  twitchLink.setAttribute('aria-label', isLive ? 'PekinWoof is live on Twitch' : 'PekinWoof on Twitch');
}

refreshTwitchStatus();
setInterval(refreshTwitchStatus, refreshInterval);
document.addEventListener('visibilitychange', refreshTwitchStatus);
