import { confirmedAccount, screenshotAccount } from './supplements.js';

export async function records(mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('ai-creator-detect', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('reports', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('reports', mode);
      const request = operation(transaction.objectStore('reports'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export function saveReport(report, transaction = records) {
  const { id, createdAt, version, link, subjects, supplements } = report;
  const sources = report.sources.map((source, index) => ({
    id: source.id, name: '圖片 ' + (index + 1), category: source.category,
    candidateHandle: screenshotAccount(source).suggestion,
    verifiedHandle: source.category === 'profile' ? source.verifiedHandle : undefined,
    accountUnavailable: source.category === 'profile' ? source.accountUnavailable : undefined,
    credentials: source.credentials, target: source.target, error: source.error,
    ocrEvidence: report.evidence
      .filter(item => item.sourceId === source.id && ['OCR', '外部結果'].includes(item.sourceType) &&
        item.claim !== source.error)
      .map(({ claim, subjectType, subjectId, sourceType, independenceGroup, originalText, excerpt, reason, limitations }) => ({
        claim, subjectType, subjectId, sourceType, independenceGroup,
        originalText: sourceType === '外部結果' ? excerpt : originalText,
        excerpt,
        reason, limitations,
      })),
  }));
  const saved = { id, createdAt, version, link, sources, supplements, accountIdentity: confirmedAccount(report),
    subjects: subjects.map(({ id: subjectId, title, level, reason, sourceIds }) => ({
      title: sources.find(source => source.id === subjectId)?.name ?? title,
      level, reason, sourceIds,
    })) };
  return transaction('readwrite', store => store.put(saved));
}
