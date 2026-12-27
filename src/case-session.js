import { confirmedAccount } from './supplements.js';

function linkKey(link) {
  if (link?.type === 'profile') return 'profile:' + link.handle.toLowerCase();
  return link ? link.type + ':' + link.url : '';
}

export function caseForLink(current, link) {
  if (!current || linkKey(current.link) === linkKey(link)) return current;
  if (!current.link && link?.type === 'profile') {
    const handle = confirmedAccount(current);
    if (handle && handle !== link.handle.toLowerCase()) return;
    return {
      sources: current.sources.map(source => ({ ...source, confirmed: false, verifiedHandle: undefined })),
      supplements: [],
    };
  }
}

export function caseSession(input, revoke) {
  const pending = [];
  const previews = new Map();
  let busy = false;
  return {
    pending, previews,
    get busy() { return busy; },
    begin() {
      if (busy) return false;
      busy = true;
      return true;
    },
    end() { busy = false; },
    reset() {
      if (busy) return false;
      pending.length = 0;
      input.value = '';
      for (const url of previews.values()) revoke(url);
      previews.clear();
      return true;
    },
  };
}
