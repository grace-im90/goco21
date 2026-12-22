// Playback only changes state.playlist. state.images remains the full media library.
// Older installations with no playlist keep their original order, including duplicate files.
const SlideList = (() => {
  const values = data => data && typeof data === 'object' ? Object.values(data).filter(Boolean) : [];
  function library(state = {}) {
    const used = new Set();
    return values(state.images).map(entry => {
      const item = typeof entry === 'string' ? { url: entry } : entry;
      const base = item.id || 'legacy:' + item.url;
      let id = base, n = 1;
      while (used.has(id)) id = base + '#' + (++n);
      used.add(id);
      return { ...item, id };
    });
  }
  function resolve(ids, files) {
    const byId = new Map(files.map(file => [file.id, file]));
    return Array.from(new Set(values(ids)), id => byId.get(id)).filter(Boolean);
  }
  function active(state, files = library(state)) {
    return state.playlist ? resolve(state.playlist.ids, files) : files;
  }
  const idsOf = list => list.map(item => item.id);
  const equal = (a,b) => a.length === b.length && a.every((id,i) => id === b[i]);
  function start(state, ids, run) {
    const valid = idsOf(resolve(ids, library(state)));
    if (!ids.length || !equal(valid, ids)) return; // someone removed a file while editing
    return { ...state, playlist: { ids: valid, run }, isPlaying: true };
  }
  function append(state, additions) {
    const files = library(state);
    // Uploading must never silently add a new poster to the shop display.
    const playlist = state.playlist || { ids: idsOf(files), run: 'legacy' };
    return { ...state, playlist, images: files.concat(additions) };
  }
  function remove(state, ids) {
    const before = library(state);
    const files = before.filter(file => !ids.has(file.id));
    const queue = idsOf(active(state, before)).filter(id => !ids.has(id));
    const presets = {};
    for (const [id,preset] of Object.entries(state.presets || {})) {
      const kept = idsOf(resolve(preset.ids, files));
      if (kept.length) presets[id] = { ...preset, ids: kept };
    }
    return { ...state, images: files, presets,
      playlist: { run: state.playlist?.run || 'legacy', ids: queue },
      isPlaying: queue.length > 0 && state.isPlaying !== false };
  }
  function safeURL(file) {
    try {
      const url = new URL(file.url);
      return url.protocol === 'https:' ? url.href : '';
    } catch { return ''; }
  }
  return { library, resolve, active, idsOf, equal, start, append, remove, safeURL };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = SlideList;
