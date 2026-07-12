const CONTENT_SCRIPT_FILES = [
  "src/vendor/gsap/gsap.min.js",
  "src/vendor/gsap/Flip.min.js",
  "src/content.js"
];
const ALLOWED_PAGE = /^(https?|file):/i;

chrome.runtime.onInstalled.addListener(scheduleInjection);
chrome.runtime.onStartup.addListener(scheduleInjection);
scheduleInjection();

function scheduleInjection() {
  injectIntoOpenTabs().catch(() => {});
}

async function injectIntoOpenTabs() {
  const tabs = await chrome.tabs.query({});

  for (const tab of tabs) {
    await injectIntoTab(tab.id, tab.url);
  }
}

async function injectIntoTab(tabId, url) {
  if (!tabId || !ALLOWED_PAGE.test(url || "")) {
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: CONTENT_SCRIPT_FILES
    });
  } catch {
    // Some pages disallow extension scripts. The declared content script still
    // handles normal page loads, so failed best-effort injection is fine.
  }
}
