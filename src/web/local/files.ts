// Offer a generated file to the viewer. Inside claude.ai the page must use the
// `downloads` capability (plain download links are blocked there); elsewhere a
// normal browser download is used.
export async function saveFile(filename: string, text: string, mime: string): Promise<'saved' | 'declined'> {
  const c = (globalThis as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
  const dl = c?.use ? ((await Promise.race([c.use('downloads').catch(() => null), new Promise((r) => setTimeout(() => r(null), 3000))])) as { save(r: { filename: string; data: string }): Promise<unknown> } | null) : null;
  if (dl) {
    try {
      await dl.save({ filename, data: text });
      return 'saved';
    } catch (e) {
      if ((e as { code?: string }).code === 'declined') return 'declined';
      throw new Error((e as { message?: string }).message ?? 'The file could not be saved.');
    }
  }
  // Installed home-screen apps (notably on iPhone) often ignore download links: use the share sheet ("Save to Files").
  const standalone = (() => {
    try {
      return matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
    } catch {
      return false;
    }
  })();
  if (standalone && typeof File !== 'undefined' && navigator.canShare) {
    const file = new File([text], filename, { type: mime });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return 'saved';
      } catch (e) {
        if ((e as Error).name === 'AbortError') return 'declined';
        // fall through to a normal download
      }
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'saved';
}
