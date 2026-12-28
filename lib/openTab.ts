/**
 * Opens a fixed destination in a new tab and says whether the browser let it.
 *
 * `window.open(url, "_blank", "noopener")` always returns null, so a blocked
 * popup cannot be told from an opened one. This opens an empty tab instead: a
 * null handle then means the browser blocked it. The empty tab is cut off from
 * this page and follows a `noreferrer` link, so the destination gets neither a
 * handle to this page nor its address.
 *
 * True means a tab was opened, never that anything was posted there. It does
 * not mean the destination loaded either: a tab that opened and then failed to
 * get there still counts as opened, because this page cannot see into it.
 */
export function openInNewTab(href: string): boolean {
  let tab: Window | null;
  try {
    tab = window.open("", "_blank");
  } catch {
    return false;
  }
  if (!tab) return false;
  try {
    tab.opener = null;
    const link = tab.document.createElement("a");
    link.href = href;
    link.rel = "noreferrer";
    tab.document.body.append(link);
    link.click();
  } catch {
    // The empty tab could not be scripted: send it there directly.
    tab.location.href = href;
  }
  return true;
}
