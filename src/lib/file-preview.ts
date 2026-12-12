/** Types a browser tab can display; anything else (Word, Excel, CSV…) is downloaded instead. */
function canPreview(blob: Blob, name: string) {
  if (/^(application\/pdf|image\/|text\/plain)/i.test(blob.type)) return true;
  return /\.(pdf|png|jpe?g|gif|webp|bmp|svg|txt)$/i.test(name);
}

function download(url: string, name: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = name || "attachment";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** Open a Blob/File in a new browser tab for preview. Types the browser can't render
 *  (Word, Excel) are downloaded once, under their real name; if the popup is blocked the
 *  file is downloaded instead. Shared by AttachmentPicker (local files) and FileAttachments
 *  (stored files). */
export function previewBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  if (!canPreview(blob, name)) {
    download(url, name);
  } else {
    // No "noopener" feature here: with it, window.open always returns null, which looked like a
    // blocked popup and downloaded a second copy. Detach the opener on the returned window instead.
    const win = window.open(url, "_blank");
    if (win) win.opener = null;
    else download(url, name); // popup blocked
  }
  // Release the blob once the new tab or download has had time to load it.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
