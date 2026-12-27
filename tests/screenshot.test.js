import test from 'node:test';
import assert from 'node:assert/strict';
import { hasAccountSubject, reportFor } from '../src/report.js';
import { caseForLink } from '../src/case-session.js';
import { saveReport } from '../src/database.js';
import { confirmedAccount } from '../src/supplements.js';
import { instagram } from '../src/evidence.js';

const screenshot = { id: 'image', category: 'profile', confidence: 95, original: 'alice\n12 posts\n45 followers\nAI-generated profile' };
const official = { id: 'official', kind: 'official', screenshotId: 'image', handle: 'alice',
  description: 'AI-generated profile', confirmed: true };
const draft = { id: 'A', createdAt: 0, sources: [screenshot], supplements: [official] };
const bound = { ...draft, sources: [{ ...screenshot, verifiedHandle: 'alice' }] };
const account = report => report.subjects.find(subject => subject.type === 'account');
const supplement = report => report.evidence.find(item => item.sourceId === 'official');

test('純個人頁截圖有帳號對象，普通相、帖文同 Reel 冇', () => {
  assert.equal(hasAccountSubject(reportFor(draft)), true);
  for (const category of ['photo', 'post']) {
    assert.equal(account(reportFor({ ...draft, sources: [{ ...screenshot, category }] })), undefined);
  }
  assert.equal(account(reportFor({ ...draft, sources: [], link: instagram('instagram.com/reel/abc') })), undefined);
});

test('可靠 OCR 預填帳號，但確認前未綁定', async () => {
  const { screenshotAccount } = await import('../src/supplements.js');
  assert.deepEqual(screenshotAccount(screenshot), { suggestion: 'alice', verified: undefined });
  assert.equal(screenshotAccount({ ...screenshot, confidence: 50 }).suggestion, 'alice');
  assert.equal(account(reportFor(draft)).title, 'Instagram 帳號');
});

test('OCR 讀錯可以用已核對帳號修正', async () => {
  const { screenshotAccount } = await import('../src/supplements.js');
  const source = { ...screenshot, verifiedHandle: 'corrected' };
  assert.deepEqual(screenshotAccount(source), { suggestion: 'alice', verified: 'corrected' });
  assert.equal(account(reportFor({ ...draft, sources: [source] })).title, '@corrected');
});

test('手動分類為個人頁即時顯示補充證據', () => {
  const photo = { ...screenshot, category: 'photo' };
  assert.equal(hasAccountSubject(reportFor({ ...draft, sources: [photo] })), false);
  photo.category = 'profile';
  assert.equal(hasAccountSubject(reportFor({ ...draft, sources: [photo] })), true);
});

test('原圖未核對帳號，手動填寫亦只屬待核實', () => {
  const source = { ...screenshot, original: 'AI-generated profile', corrected: '@alice' };
  assert.equal(supplement(reportFor({ ...draft, sources: [source] }))?.verification, '待核實');
});

test('同一原圖只計一組，否定同引用唔算官方標籤', () => {
  const result = reportFor({ ...bound, supplements: [official, { ...official, id: 'again' }] });
  assert.equal(account(result).level, 4);
  assert.equal(account(result).sourceIds.length, 1);
  for (const description of ['Not an AI-generated profile', '"AI-generated profile"']) {
    assert.equal(account(reportFor({ ...bound, supplements: [{ ...official, description }] })).level, 3);
  }
});

test('截圖帳號 A 後貼 B，隔離個案', () => {
  assert.equal(caseForLink(bound, instagram('instagram.com/bob')), undefined);
});

test('移除原圖後官方證據失效，即使仍有個人頁連結', () => {
  const result = reportFor({ ...bound, sources: [], link: instagram('instagram.com/alice') });
  assert.equal(account(result).level, 3);
  assert.equal(supplement(result)?.strength, 0);
});

test('保存再重開保留已核對嘅帳號同官方證據', async () => {
  let persisted;
  await saveReport(reportFor(bound), async (_mode, operation) => operation({ put: value => { persisted = structuredClone(value); } }));
  assert.equal(persisted.sources[0].verifiedHandle, 'alice');
  assert.equal(persisted.sources[0].original, undefined);
  assert.equal(account(reportFor(persisted)).title, '@alice');
  assert.equal(account(reportFor(persisted)).level, 4);
});

const slide1 = { ...screenshot, confidence: 81,
  original: '<\n\ncarlysuen1122 &\n\nCarly Suene@ her/she\n\n(M\n\n207\n\n4.48\n\n3,240\n\nbe\n\n則 帖子\n位 粉絲\n追蹤 中' };

for (const [name, original, expected] of [
  ['slide1 OCR 信心 81%', slide1.original, 'carlysuen1122'],
  ['返回箭嘴同空行', '<\n\n←\n\nalice_1.test\n帖子\n粉絲', 'alice_1.test'],
  ['帳號旁邊圖示', '‹ alice ✓\n12 posts\n45 fol low ers', 'alice'],
  ['統計喺第四行之後', 'alice\nCarly Suene\n她／她\n…\n帖 子\n追 蹤 中', 'alice'],
  ['顯示名稱似帳號', 'alice\n帖子\n粉絲\nCarly', 'alice'],
  ['簡介提及其他帳號', 'alice\n帖子\n粉絲\nFollow @bob\n@carol', 'alice'],
]) {
  test(name, async () => {
    const { screenshotAccount } = await import('../src/supplements.js');
    assert.equal(screenshotAccount({ ...slide1, original }).suggestion, expected);
  });
}

test('座標優先，以畫面順序搵帳號同統計', async () => {
  const { screenshotAccount } = await import('../src/supplements.js');
  const line = (text, y0) => ({ text, box: { x0: 20, x1: 120, y0, y1: y0 + 20 } });
  assert.equal(screenshotAccount({ ...slide1, original: 'bio\n@other',
    lines: [line('@other', 360), line('粉絲', 210), line('alice', 40), line('帖子', 210)],
  }).suggestion, 'alice');
});

test('候選不明或 OCR 冇帳號只進第二級，明確缺少帳號進第三級', async () => {
  const { screenshotAccountLevel } = await import('../src/supplements.js');
  for (const original of ['alice\nbob\n帖子\n粉絲', '', '帖子\n粉絲']) {
    assert.equal(screenshotAccountLevel({ ...slide1, original }), 2);
  }
  assert.equal(screenshotAccountLevel(slide1), 1);
  assert.equal(screenshotAccountLevel({ ...slide1, accountUnavailable: true }), 3);
});

test('預填未確認同確定原圖冇帳號均禁止成為強證據', () => {
  for (const source of [screenshot, { ...screenshot, accountUnavailable: true, verifiedHandle: 'alice' }]) {
    assert.equal(supplement(reportFor({ ...draft, sources: [source] }))?.strength, 0);
  }
});

test('R1 補充證據原因按三個核對狀態互斥顯示，重開後一致', async () => {
  for (const [source, reason] of [
    [screenshot, '已辨識帳號名稱，請對照原圖並確認官方標籤。'],
    [{ ...screenshot, original: '' }, '請對照原圖，輸入並確認截圖頂部顯示嘅帳號名稱。'],
    [{ ...screenshot, accountUnavailable: true }, '未能確認證據所屬帳號。請加入顯示帳號名稱嘅完整個人頁截圖，或者提供可核對嘅原始來源。'],
  ]) {
    const report = reportFor({ ...draft, sources: [source] });
    assert.equal(supplement(report).reason, reason);
    const saved = await roundTrip(report);
    assert.equal(supplement(reportFor(saved)).reason, reason);
  }
});

function roundTrip(report) {
  return saveReport(report, async (_mode, operation) => operation({ put: structuredClone }));
}

test('R2 同一官方標籤嘅兩張截圖只計一組，獨立創作者聲明先可以升第五級', () => {
  const current = { ...bound, sources: [...bound.sources, { ...bound.sources[0], id: 'crop' }],
    supplements: [official, { ...official, id: 'crop-label', screenshotId: 'crop' }] };
  const report = reportFor(current);
  const labels = report.evidence.filter(item => item.sourceType === '補充證據');
  assert.equal(labels.length, 2);
  assert.equal(labels[0].independenceGroup, labels[1].independenceGroup);
  assert.equal(account(report).level, 4);
  current.supplements.push({ id: 'statement', kind: 'creator', source: 'https://example.org/about',
    group: 'creator-statement', description: '此人物由 AI 生成', confirmed: true, handle: 'alice' });
  assert.equal(account(reportFor(current)).level, 5);
});

test('R3 另一帳號嘅身份線索屬於截圖，保存重開同舊報告亦隔離', async () => {
  const bob = { ...screenshot, id: 'bob-image', name: 'private.jpg',
    original: 'bob\n12 posts\n45 followers\nAI-generated profile\n私人簡介',
    lines: [{ text: 'bob', box: { x0: 10, y0: 10, y1: 20 } },
      { text: '12 posts', box: { x0: 10, y0: 40, y1: 50 } },
      { text: '45 followers', box: { x0: 10, y0: 60, y1: 70 } }], dimensions: [100, 200] };
  const current = { ...bound, sources: [...bound.sources, bob] };
  const clue = report => report.evidence.find(item => item.sourceId === bob.id && item.claim === '個人頁身份線索待核實');
  const report = reportFor(current);
  assert.equal(clue(report).subjectType, 'image');
  assert.equal(clue(report).subjectId, bob.id);
  assert.ok(report.next.some(message => message.includes('@bob') && message.includes('@alice')));
  const saved = await roundTrip(report);
  assert.doesNotMatch(JSON.stringify(saved), /private\.jpg|私人簡介|"lines"|"dimensions"/);
  const reopened = reportFor(saved);
  assert.equal(clue(reopened).subjectId, bob.id);
  assert.ok(reopened.next.some(message => message.includes('@bob') && message.includes('@alice')));
  Object.assign(saved.sources[1].ocrEvidence[0], { subjectType: 'account', subjectId: 'account' });
  assert.equal(clue(reportFor(saved)).subjectId, bob.id);
  bob.verifiedHandle = 'alice';
  assert.equal(clue(reportFor(current)).subjectType, 'account');
  assert.equal(clue(reportFor(await roundTrip(reportFor(current)))).subjectType, 'account');
});

test('R4 移除 Alice 截圖後保留帳號，Bob 用新個案保存', async () => {
  const stored = new Map();
  const save = current => saveReport(reportFor(current), async (_mode, operation) =>
    operation({ put: value => stored.set(value.id, structuredClone(value)) }));
  const statement = { id: 'statement', kind: 'creator', source: 'https://example.org/alice',
    handle: 'alice', group: 'creator', description: '此人物由 AI 生成', confirmed: true };
  await save({ ...bound, supplements: [statement] });
  const current = structuredClone(stored.get('A'));
  const bob = { id: 'bob-image', category: 'profile', original: 'bob\n12 posts\n45 followers' };
  current.sources.push(bob);
  current.sources = current.sources.filter(source => source.id !== screenshot.id);
  const existing = confirmedAccount(current);
  if (!existing || existing === 'bob') bob.verifiedHandle = 'bob';
  if (bob.verifiedHandle) {
    await save(current);
  } else {
    await save({ id: 'B', createdAt: 1, sources: [{ ...bob, verifiedHandle: 'bob' }], supplements: [] });
  }
  assert.equal(account(reportFor(current)).title, '@alice');
  assert.equal(account(reportFor(stored.get('A'))).title, '@alice');
  assert.equal(reportFor(stored.get('A')).evidence.find(item => item.sourceId === statement.id).verification, '已驗證');
  assert.equal(account(reportFor(stored.get('B'))).title, '@bob');
  assert.ok(!reportFor(stored.get('B')).evidence.some(item => item.sourceId === statement.id));
});
