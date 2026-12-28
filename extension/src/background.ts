import { ClipStorage } from "./storage.js";

const storage = new ClipStorage();

async function refreshBadge(): Promise<void> {
  const clips = await storage.list();
  const text = clips.length > 0 ? String(clips.length) : "";
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: "#2563eb" });
}

chrome.runtime.onInstalled.addListener(() => {
  void refreshBadge();
});

chrome.runtime.onStartup.addListener(() => {
  void refreshBadge();
});

chrome.runtime.onMessage.addListener((message: { type?: string }, _sender, sendResponse) => {
  if (message.type === "REFRESH_BADGE") {
    void refreshBadge().then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});
