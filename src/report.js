import { disclosures, categories, evaluate } from './evidence.js';

import { accountHandle, confirmedAccount, screenshotAccount, supplementEvidence } from './supplements.js';

const types = {
  trainedAlgorithmicMedia: '由生成模型建立',
  compositeWithTrainedAlgorithmicMedia: '包含 AI 生成內容',
  digitalCapture: '數碼拍攝來源',
};
const accountId = 'account';

export function hasAccountSubject(report) {
  return report.subjects.some(subject => subject.type === 'account');
}

export function reportFor(current) {
  const { id, sources, link, createdAt } = current;
  const evidence = [];
  const accountWarnings = [];
  const handle = confirmedAccount(current);
  const account = Boolean(handle) || link?.type === 'profile' || sources.some(item => item.category === 'profile');
  const add = (source, claim, options = {}) => {
    evidence.push({
      id: id + '-' + (evidence.length + 1), caseId: id, sourceId: source.id,
      subjectType: 'image', subjectId: source.id, direction: 'unknown', strength: 0,
      sourceType: 'OCR', verification: '待確認', independenceGroup: source.id,
      originalText: '', reason: claim, limitations: '', createdAt, claim, ...options,
    });
  };
  if (link?.url) add({ id: 'link' }, '只有連結，未取得頁面內容', {
    subjectType: link.type === 'profile' ? 'account' : 'post',
    subjectId: link.type === 'profile' ? accountId : 'link',
    sourceType: '連結', originalText: link.url,
  });
  if (account) for (const entry of current.supplements ?? []) {
    const owner = accountHandle(entry.handle);
    if (!entry.screenshotId && owner && owner !== handle) continue;
    const item = supplementEvidence(entry, current);
    if (!item) continue;
    const screenshot = sources.find(source => source.id === entry.screenshotId);
    const scopedToScreenshot = screenshot && (!handle || screenshotAccount(screenshot).verified !== handle);
    add(entry, item.claim, { ...item, sourceType: '補充證據',
      subjectType: scopedToScreenshot ? 'image' : 'account',
      subjectId: scopedToScreenshot ? screenshot.id : accountId,
    });
  }
  for (const source of sources) {
    const text = source.corrected ?? source.original ?? '';
    const found = disclosures(text);
    const { suggestion, verified } = screenshotAccount(source);
    const target = handle && verified === handle
      ? { subjectType: 'account', subjectId: accountId }
      : { subjectType: 'image', subjectId: source.id };
    const candidate = verified ?? suggestion;
    if (handle && candidate && candidate !== handle) {
      accountWarnings.push((source.name ? source.name + '：' : '') + '辨識到 @' + candidate + '，同今次分析嘅 @' + handle + ' 唔一致。請對照原圖核對帳號。');
    }
    if (source.error) add(source, source.error);
    if (source.ocrEvidence) {
      for (const item of source.ocrEvidence) {
        const photo = sources.find(other => other.id === item.subjectId && other.category === 'photo');
        add(source, item.claim, item.sourceType === '外部結果' && item.subjectType === 'image' && !photo
          ? { ...item, subjectId: source.id }
          : source.category === 'profile' && item.sourceType === 'OCR' ? { ...item, ...target } : item);
      }
    } else {
      if (source.category === 'profile') {
        if (found.more) add(source, '簡介未完全展開', { ...target, limitations: '請加入展開「更多」之後嘅截圖。' });
        const claim = found.label || found.fictional || found.mention;
        if (claim) add(source, '個人頁身份線索待核實', {
          ...target, originalText: claim,
          reason: '截圖文字可能係否定、引用、簡介描述或討論其他人物。',
          limitations: '請對照來源同所屬帳號，再用「補充證據」記錄已核實嘅聲明。',
        });
        else add(source, '未見明確 AI 身份聲明', target);
      }
      if (['hive', 'nai', 'bot'].includes(source.category)) {
        const subject = sources.find(item => item.id === source.target && item.category === 'photo');
        const verdict = text.match(/(?:verdict|result|判斷|結果)\s*[:：]\s*((?:AI(?:[ -]generated)?|NAI|human|真人)(?![\w-])(?:\s+\d+(?:\.\d+)?%)?)/i);
        add(source, categories[source.category], {
          subjectId: subject?.id ?? source.id,
          independenceGroup: subject?.id ?? source.id,
          originalText: text, sourceType: '外部結果',
          excerpt: verdict?.[0],
          reason: /^(?:NAI|human|真人)/i.test(verdict?.[1] ?? '')
            ? '工具未檢出 AI 特徵。結果未能核實拍攝來源或人物身份。'
            : '外部結果有待核對。',
          limitations: '偵測結果只適用於相應圖片，同一張相嘅工具結果互相關聯。',
        });
      }
      if (source.category === 'post' && found.mention) add(source, '帖文或留言提及 AI', {
        subjectType: 'account', subjectId: accountId, originalText: found.mention,
        limitations: '帖文或留言字眼未能核實人物身份。',
      });
    }
    if (!source.credentials) continue;
    const credential = source.credentials;
    const failed = credential.state === '憑證驗證失敗';
    const mismatch = credential.detail?.includes('assertion.dataHash.mismatch');
    add(source, credential.state, { sourceType: 'C2PA', originalText: credential.detail,
      limitations: mismatch ? '圖片內容同憑證記錄不一致，可能經過修改或重新處理。未能確認修改原因。' :
        '憑證只描述匯入檔案。截圖入面嘅原始相片要獨立核對。' });
    if (failed) continue;
    for (const type of credential.types) {
      const capture = type === 'digitalCapture';
      const composite = type === 'compositeWithTrainedAlgorithmicMedia';
      add(source, types[type], {
        sourceType: 'C2PA', originalText: type,
        strength: credential.trusted ? (composite ? 2 : 3) : 0,
        direct: !composite, direction: credential.trusted ? (capture ? 'human' : 'ai') : 'unknown',
        verification: credential.trusted ? '已驗證' : '待確認',
        limitations: capture ? '拍攝來源未能核實相中人物身份或後續編輯。' : '有效範圍只包括呢個檔案。',
      });
    }
  }
  const subjects = [
    ...(account ? [{ id: accountId, type: 'account', title: handle ? '@' + handle : 'Instagram 帳號' }] : []),
    ...(link && ['post', 'reel'].includes(link.type) ? [{ id: 'link', type: 'post', title: 'Instagram ' + (link.type === 'post' ? '帖文' : 'Reel') }] : []),
    ...sources.map(source => ({ id: source.id, type: 'image', title: source.name })),
  ];
  return {
    ...current, evidence,
    subjects: subjects.map(subject => ({ ...subject, ...evaluate(evidence, subject.type, subject.id) })),
    next: [
      ...new Set(accountWarnings),
      ...(evidence.some(item => item.claim === '簡介未完全展開') ? ['加入展開「更多」之後嘅完整簡介截圖。'] : []),
      ...(account ? ['加入可追溯嘅獨立人物活動紀錄，或者核對 Instagram 官方標籤。'] : []),
      ...(sources.some(item => item.category !== 'photo') || !sources.length ? ['加入原始相片，以檢查檔案嘅內容憑證。'] : []),
    ],
  };
}
