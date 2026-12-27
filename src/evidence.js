export function instagram(input) {
  const value = input.trim();
  if (!value) return null;
  try {
    const url = new URL(/^[a-z][\w+.-]*:/i.test(value) ? value : 'https://' + value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !['instagram.com', 'www.instagram.com', 'm.instagram.com'].includes(url.hostname)) return { type: 'invalid' };
    const path = url.pathname.match(/^\/([\w.]+)(?:\/([\w-]+))?\/?$/);
    url.search = '';
    url.hash = '';
    if (path && ['p', 'reel', 'tv'].includes(path[1]) && path[2]) {
      return { url: url.href, type: path[1] === 'p' ? 'post' : 'reel' };
    }
    if (path && !path[2] && /^[a-z\d._]{1,30}$/i.test(path[1]) &&
        !/^(?:p|reels?|tv|accounts|explore|direct|share|stories|about|legal|developer|api|web|oauth|challenge)$/i.test(path[1])) {
      return { url: url.href, type: 'profile', handle: path[1] };
    }
    return { type: 'unresolved', url: url.href };
  } catch {
    return { type: 'invalid' };
  }
}

export const categories = {
  profile: 'Instagram 個人頁', post: 'Instagram 帖文／留言', hive: 'Hive 結果',
  nai: 'AI or NAI 結果', bot: 'AIBotOrNot 結果', credentials: '內容憑證截圖', photo: '普通相片',
};

export function classify(raw) {
  const text = raw.normalize('NFKC').replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu, '');
  if (/\bhive\b/i.test(text) && /ai.generated|deepfake|score|分數/i.test(text)) return 'hive';
  if (/\bai\s*or\s*nai\b/i.test(text) && /verdict|confidence|result|結果/i.test(text)) return 'nai';
  if (/ai\s*bot\s*or\s*not/i.test(text) && /votes?|profile|投票/i.test(text)) return 'bot';
  if (/content credentials|內容憑證/i.test(text) && /source|manifest|來源|紀錄/i.test(text)) return 'credentials';
  const profileCues = [/帖子|貼文|posts\b/i, /粉絲|追蹤者|followers\b/i, /追蹤中|following\b/i];
  if (profileCues.filter(cue => cue.test(text)).length >= 2) return 'profile';
  if (/查看.*留言|view all.*comments|(?:likes?|讚好).*(?:comments?|留言)|(?:留言|comments?).*(?:likes?|讚好)/is.test(text)) return 'post';
  return 'photo';
}

export function disclosures(raw) {
  const text = raw.normalize('NFKC').replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu, '');
  return {
    label: text.match(/\bAI[\s‐‑–-]+generated\s+profile\b/i)?.[0],
    fictional: text.match(/(?<![\p{L}])(?:entirely fictional (?:person|character)|this (?:person|character) is (?:entirely )?fictional)\b|(?:本人物|此人物|本人設)(?:係|是|為)?(?:完全|純屬)虛構|人物完全虛構/iu)?.[0],
    mention: text.match(/\bAI[\s‐‑–-]+(?:creator|generated)\b|\bvirtual influencer\b|AI\s*生成|虛擬網紅/i)?.[0],
    more: /更多|\.{2,}\s*more\b|…\s*more\b/i.test(text),
  };
}

export function evaluate(items, subjectType, subjectId) {
  const candidates = items.filter(item => item.subjectType === subjectType && item.subjectId === subjectId &&
    item.verification === '已驗證' && item.direction !== 'unknown' && item.strength >= 2)
    .sort((a, b) => b.strength - a.strength || Number(Boolean(b.direct)) - Number(Boolean(a.direct)));
  const groups = new Set();
  const sources = new Set();
  const eligible = candidates.filter(item => {
    const group = item.direction + ':' + item.independenceGroup;
    const source = item.direction + ':' + (item.sourceKey ?? item.sourceId);
    if (groups.has(group) || sources.has(source)) return false;
    groups.add(group);
    sources.add(source);
    return true;
  });
  const ai = eligible.filter(item => item.direction === 'ai');
  const human = eligible.filter(item => item.direction === 'human');
  const directAI = ai.some(item => item.strength === 3 && item.direct);
  const strongHuman = human.some(item => item.strength === 3);
  let level = 3;
  let reason = '現有資料不足，或者只有弱線索。';
  if (ai.length && human.length) {
    reason = '可追溯證據有分歧，需要核實相反線索。';
  } else if (directAI || ai.length >= 2) {
    level = directAI && ai.length >= 2 ? 5 : 4;
    reason = level === 5 ? '有直接強證據及獨立佐證。' : '有直接強證據，或有互相支持嘅獨立證據。';
  } else if (human.length) {
    level = strongHuman && human.length >= 2 ? 1 : 2;
    reason = '有可追溯資料支持真實人物或拍攝來源。';
  }
  return { level, reason, sourceIds: [...new Set(eligible.map(item => item.sourceId))] };
}
