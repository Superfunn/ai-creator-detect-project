export const unverifiedAccount = '未能確認證據所屬帳號。請加入顯示帳號名稱嘅完整個人頁截圖，或者提供可核對嘅原始來源。';

export function accountHandle(value = '') {
  return value.trim().toLowerCase().match(/^@?(?!\.)(?!.*\.\.)([a-z0-9._]{1,30})(?<!\.)$/)?.[1];
}

const statistics = [
  /(?:帖子|貼文|貼子|^posts?$)/i,
  /(?:粉絲|追蹤者|^followers?$)/i,
  /(?:追蹤中|正在追蹤|^following$)/i,
];

function profileStatistics(line) {
  const compact = line.replace(/[\s\d.,萬万則位]+/g, '');
  return statistics.flatMap((pattern, index) => pattern.test(compact) ? [index] : []);
}

export function screenshotAccount(source) {
  if (source.category !== 'profile') return {};
  if (source.accountUnavailable) return {};
  const positioned = (source.lines ?? []).filter(line => line.text?.trim() &&
    Number.isFinite(line.box?.y0) && Number.isFinite(line.box?.y1))
    .sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0);
  const lines = positioned.length ? positioned : (source.original ?? '').split(/\r?\n/)
    .filter(text => text.trim()).slice(0, 15).map(text => ({ text }));

  const clean = line => line.text.trim()
    .replace(/^[<‹←❮]+\s*/, '')
    .replace(/\s*[^\p{L}\p{N}\s._@:/-]+$/u, '').trim();
  const first = lines.findIndex(line => /[\p{L}\p{N}]/u.test(clean(line)));
  const header = lines[first];
  const dimensions = source.dimensions;
  const nearTop = !header?.box || !dimensions?.[1] || header.box.y0 <= dimensions[1] * 0.2;
  const suggestion = header && nearTop && !profileStatistics(clean(header)).length &&
    accountHandle(clean(header));
  const below = lines.slice(first + 1);
  const firstStat = below.findIndex(line => profileStatistics(clean(line)).length);
  const headerHeight = header?.box && Math.max(1, header.box.y1 - header.box.y0);
  const beforeStats = below.slice(0, Math.max(firstStat, 0));
  // Without geometry, a display name or other prose ends the title area.
  const endTitle = beforeStats.findIndex(line => {
    const value = clean(line);
    return /[\p{L}\p{N}]/u.test(value) && !accountHandle(value);
  });
  const titleLines = !headerHeight && endTitle >= 0 ? beforeStats.slice(0, endTitle) : beforeStats;
  const ambiguous = titleLines.some(line => {
    const candidate = accountHandle(clean(line));
    return candidate && candidate !== suggestion &&
      (!headerHeight || line.box.y0 - header.box.y0 <= headerHeight * 1.5);
  });
  const markers = new Set(below.flatMap(line =>
    !header?.box || line.box.y0 >= header.box.y1 ? profileStatistics(clean(line)) : []));
  return {
    suggestion: source.ocrEvidence ? accountHandle(source.candidateHandle) :
      suggestion && markers.size >= 2 && !ambiguous ? suggestion : undefined,
    verified: accountHandle(source.verifiedHandle),
  };
}

export function screenshotAccountLevel(source) {
  if (source.accountUnavailable) return 3;
  const { suggestion, verified } = screenshotAccount(source);
  return suggestion || verified ? 1 : 2;
}

export function confirmedAccount({ link, sources, accountIdentity }) {
  return accountHandle(link?.type === 'profile' ? link.handle : undefined) ?? accountHandle(accountIdentity) ??
    sources.map(source => screenshotAccount(source).verified).find(Boolean);
}

export const supplementKinds = {
  official: { title: '平台官方 AI 人物標籤', direction: 'ai', strength: 3 },
  creator: { title: '創作者明確聲明人物由 AI 生成', direction: 'ai', strength: 3 },
  activity: { title: '獨立第三方人物活動紀錄', direction: 'human', strength: 2 },
  identity: { title: '可追溯真人身份證據', direction: 'human', strength: 3 },
  other: { title: '其他反證', direction: 'unknown', strength: 0 },
};

export function evidenceURL(value) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password) return;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|igsh$|fbclid$)/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url.href.replace(/\/$/, '');
  } catch {
    return undefined;
  }
}

const accountReasons = {
  1: '已辨識帳號名稱，請對照原圖並確認官方標籤。',
  2: '請對照原圖，輸入並確認截圖頂部顯示嘅帳號名稱。',
  3: unverifiedAccount,
};

export function supplementEvidence(entry, report) {
  const kind = Object.hasOwn(supplementKinds, entry.kind) && supplementKinds[entry.kind];
  const handle = confirmedAccount(report);
  const screenshot = report.sources.find(item => item.id === entry.screenshotId && item.category === 'profile');
  const verified = screenshot && screenshotAccount(screenshot).verified;
  const source = entry.screenshotId ?? evidenceURL(entry.source);
  const group = (entry.screenshotId ?? entry.group ?? '').trim().normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
  const description = entry.description.trim();
  if (!kind || !source || !group || !description) return;
  const belongs = Boolean(handle && (entry.screenshotId ? verified === handle && entry.handle === handle :
    report.link?.type === 'profile' || entry.handle === handle));
  const official = screenshot && belongs && /^AI[- ]generated profile[.!]?$/i.test(description);
  const creator = /^(?:(?:我|本人物|此人物|呢個人物|此角色)(?:係|是)?(?:由|用)?\s*AI\s*(?:生成|製作|創造)(?:嘅|的|人物|角色)*|(?:I am|This (?:person|character) is) (?:an? )?AI[- ]generated(?: (?:person|character))?)[。.!]?$/i.test(description);
  const confirmed = entry.confirmed && belongs && (entry.kind === 'official' ? official : entry.kind === 'creator' ? creator : true);
  const pendingReason = screenshot && !verified
    ? accountReasons[screenshotAccountLevel(screenshot)]
    : screenshot && verified !== handle
      ? '請核對截圖上顯示嘅帳號，同今次分析嘅帳號要一致。'
      : belongs || verified ? '來源或身份聲明有待核對。' : unverifiedAccount;
  return {
    claim: kind.title, originalText: description, sourceKey: source,
    independenceGroup: official && confirmed ? 'instagram:official-profile-label:' + handle : group,
    direction: confirmed ? kind.direction : 'unknown',
    strength: confirmed ? kind.strength : 0,
    verification: confirmed ? '已驗證' : '待核實',
    direct: confirmed && kind.direction === 'ai',
    reason: confirmed ? '由使用者對照來源並確認屬於本個案人物。' : pendingReason,
    limitations: '由使用者提供同核實。轉載同一原始來源應歸入同一組。',
  };
}
