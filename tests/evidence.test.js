import test from 'node:test';
import assert from 'node:assert/strict';
import { instagram, classify, disclosures, evaluate } from '../src/evidence.js';
import { reportFor } from '../src/report.js';
import { describeManifest } from '../src/manifest-evidence.js';

const link = instagram('https://www.instagram.com/example/?igsh=secret');
const photo = { id: 'photo', name: '原相.jpg', category: 'photo' };
const report = (...sources) => reportFor({ id: 'test', createdAt: 0, link, sources });
const trusted = (...types) => ({ trusted: true, state: '已驗證來源', types });
const outcomes = result => result.subjects.map(item => item.level);

test('Instagram 帳號、帖文、Reel、偽裝網域、分享連結及保留路徑', () => {
  assert.deepEqual(link, { type: 'profile', handle: 'example', url: 'https://www.instagram.com/example/' });
  assert.equal(instagram('instagram.com/p/Ab-_2').type, 'post');
  assert.equal(instagram('instagram.com/reel/Ab12/').type, 'reel');
  assert.equal(instagram('https://instagram.com/phish/name').type, 'unresolved');
  assert.equal(instagram('https://instagram.com/share/reel/abc').type, 'unresolved');
  assert.equal(instagram('instagram.com/accounts').type, 'unresolved');
  for (const invalid of ['instagram.com.example.com/a', 'https://instagram.com@example.com/a',
    'https://example@instagram.com/a', 'javascript:alert(1)', 'https://instagram.com:444/a']) {
    assert.equal(instagram(invalid).type, 'invalid');
  }
});

test('分類需要組合線索', () => {
  for (const [raw, type] of [
    ['25 帖子 100 粉 絲 追蹤中', 'profile'], ['查看所有 12 則留言', 'post'],
    ['Hive Deepfake 95%', 'hive'], ['AI or NAI Verdict', 'nai'],
    ['AIBotOrNot votes', 'bot'], ['Content Credentials 來源', 'credentials'],
    ['AI 95%', 'photo'], ['Hive', 'photo'], ['', 'photo'],
  ]) assert.equal(classify(raw), type);
});

test('披露字眼、官方標籤同更多提示', () => {
  assert.equal(disclosures('AI-Creator … 更 多').mention, 'AI-Creator');
  assert.equal(disclosures('AI-Creator … 更 多').more, true);
  assert.equal(disclosures('AI-generated profile').label, 'AI-generated profile');
  assert.equal(disclosures('此人物是完全虛構').fictional, '此人物是完全虛構');
  assert.equal(disclosures('佢寫 AI 教學').mention, undefined);
});

test('單張可信 AI 圖片唔會判定帳號係 AI', () => {
  assert.deepEqual(outcomes(report({ ...photo, credentials: trusted('trainedAlgorithmicMedia') })), [3, 4]);
});
test('AI Creator 同未確認 OCR 唔足以判斷虛構人物', () => {
  const profile = { ...photo, category: 'profile', confirmed: true };
  assert.equal(outcomes(report({ ...profile, original: 'AI Creator' }))[0], 3);
  assert.equal(outcomes(report({ ...profile, original: 'AI-generated profile', confirmed: false }))[0], 3);
});
test('冇 C2PA 唔支持真人', () => {
  const result = report({ ...photo, credentials: { state: '未發現內容憑證', types: [] } });
  assert.deepEqual(outcomes(result), [3, 3]);
  assert.ok(result.evidence.every(item => item.direction === 'unknown'));
});
test('同一份報告同檢測同一相片嘅外部結果唔加強結論', () => {
  const hive = { id: 'hive', name: 'Hive', category: 'hive', original: 'Verdict: AI 94%', target: photo.id };
  const nai = { ...hive, id: 'nai', category: 'nai', original: 'Verdict: AI 83%' };
  const result = report(photo, hive, hive, nai);
  assert.ok(outcomes(result).every(level => level === 3));
  assert.equal(new Set(result.evidence.filter(item => item.sourceType === '外部結果').map(item => item.independenceGroup)).size, 1);
});
test('互相矛盾嘅強證據返回未能判斷', () => {
  assert.deepEqual(outcomes(report({ ...photo, credentials: trusted('trainedAlgorithmicMedia', 'digitalCapture') })), [3, 3]);
});
test('保留外部工具百分比原文', () => {
  const results = report(photo, ...['12%', '98%'].map((score, index) => ({
    ...photo, id: 'report-' + index, category: 'hive', original: 'Hive Verdict: AI ' + score, target: photo.id,
  })));
  assert.deepEqual(results.evidence.filter(item => item.sourceType === '外部結果').map(item => item.originalText),
    ['Hive Verdict: AI 12%', 'Hive Verdict: AI 98%']);
  assert.equal(results.subjects[1].level, 3);
});
test('修正或移除截圖會重新整理待核實線索', () => {
  const profile = { ...photo, category: 'profile', original: 'AI-generated profile' };
  const snippet = result => result.evidence.find(item => item.claim === '個人頁身份線索待核實')?.originalText;
  assert.equal(snippet(report(profile)), 'AI-generated profile');
  assert.equal(snippet(report({ ...profile, corrected: 'AI Creator' })), 'AI Creator');
  assert.equal(snippet(report()), undefined);
});
test('判斷有來源，證據有原文、理由同限制', () => {
  const result = report({ ...photo, credentials: trusted('digitalCapture') });
  assert.deepEqual(result.subjects[1].sourceIds, [photo.id]);
  const item = result.evidence.find(item => item.direction === 'human');
  assert.equal(item.sourceId, photo.id);
  for (const key of ['id', 'caseId', 'originalText', 'reason', 'limitations', 'verification', 'independenceGroup']) {
    assert.ok(item[key], key);
  }
});
test('已核實強證據加獨立佐證先可達最高級別', () => {
  const strong = { subjectType: 'account', subjectId: 'account', verification: '已驗證', strength: 3,
    direction: 'ai', direct: true, sourceId: 'official', independenceGroup: 'official' };
  const medium = { ...strong, sourceId: 'other', independenceGroup: 'other', strength: 2, direct: false };
  assert.equal(evaluate([strong, medium], 'account', 'account').level, 5);
  assert.equal(evaluate([strong, { ...medium, independenceGroup: 'official' }], 'account', 'account').level, 4);
});

test('C2PA 只讀取有效作用中憑證動作嘅 IPTC 類型', () => {
  const types = ['trainedAlgorithmicMedia', 'compositeWithTrainedAlgorithmicMedia', 'digitalCapture'];
  const assertions = [
    { label: 'c2pa.actions.v2', data: { actions: types.map(type => ({
      action: 'c2pa.created', digitalSourceType: 'http://cv.iptc.org/newscodes/digitalsourcetype/' + type,
    })) } },
    { label: 'c2pa.actions', data: { actions: [
      { action: 'c2pa.created', digitalSourceType: 'https://example.com/x/trainedAlgorithmicMedia' },
    ] } },
    { label: 'example.note', data: { digitalSourceType: 'trainedAlgorithmicMedia' } },
  ];
  const store = { active_manifest: 'active', manifests: { active: { assertions } } };
  assert.deepEqual(describeManifest({ ...store, validation_state: 'Trusted' }), {
    state: '已驗證來源', detail: '', types, trusted: true,
  });
  assert.equal(describeManifest({ ...store, validation_state: 'Valid',
    validation_status: [{ code: 'signingCredential.untrusted' }] }).state, '有來源聲明，信任未核實');
  assert.equal(describeManifest({ ...store, validation_state: 'Invalid',
    validation_status: [{ code: 'assertion.dataHash.mismatch' }] }).state, '憑證驗證失敗');
  assert.equal(describeManifest({}).state, '未發現內容憑證');
});

test('C2PA 放置 AI 素材只支持局部合成', () => {
  const result = describeManifest({ active_manifest: 'active', validation_state: 'Trusted',
    manifests: { active: { assertions: [{ label: 'c2pa.actions.v2', data: { actions: [
      { action: 'c2pa.placed', digitalSourceType: 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia' },
    ] } }] } } });
  assert.deepEqual(result.types, ['compositeWithTrainedAlgorithmicMedia']);
  assert.equal(outcomes(report({ ...photo, credentials: result }))[1], 3);
});

test('Invalid 優先於信任失敗代碼，未知狀態保持未核實', () => {
  const store = { active_manifest: 'active', manifests: { active: {} } };
  const trustFailure = [{ code: 'signingCredential.untrusted' }];
  assert.equal(describeManifest({ ...store, validation_state: 'Invalid', validation_status: trustFailure }).state,
    '憑證驗證失敗');
  assert.equal(describeManifest({ ...store, validation_state: 'FutureState' }).state, '未能檢查內容憑證');
  assert.equal(describeManifest({ ...store, validation_state: 'Trusted', validation_status: trustFailure }).trusted, false);
  assert.equal(describeManifest({ ...store, validation_state: 'Trusted',
    validation_status: [{ code: 'assertion.dataHash.mismatch' }] }).state, '憑證驗證失敗');
});

test('內容摘要不符時保留原因，舊報告內嘅失效生成聲明亦唔入證據', () => {
  const credential = {
    state: '憑證驗證失敗', types: ['trainedAlgorithmicMedia'],
    detail: 'signingCredential.untrusted、assertion.dataHash.mismatch', trusted: true,
  };
  const result = report({ ...photo, credentials: credential });
  assert.deepEqual(outcomes(result), [3, 3]);
  const evidence = result.evidence.filter(item => item.sourceType === 'C2PA');
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0].direction, 'unknown');
  assert.equal(evidence[0].limitations, '圖片內容同憑證記錄不一致，可能經過修改或重新處理。未能確認修改原因。');
});

test('M1 換帳號新開個案，同帳號沿用，純截圖綁定帳號要重新確認', async () => {
  const { caseForLink } = await import('../src/case-session.js');
  const original = { id: 'A', link, sources: [{ ...photo, confirmed: true }], supplements: [{}] };
  assert.equal(caseForLink(original, instagram('instagram.com/EXAMPLE')).id, 'A');
  assert.equal(caseForLink(original, instagram('instagram.com/another')), undefined);
  const attached = caseForLink({ ...original, link: null }, link);
  assert.equal(attached.id, undefined);
  assert.equal(attached.sources[0].confirmed, false);
  assert.deepEqual(attached.supplements, []);
});

test('M2 否定、虛構、引用同簡介標籤字樣都唔足以確認 AI 身份', () => {
  for (const original of ['Not an AI-generated profile', 'This character is fictional',
    'My friend has an AI-generated profile', '"AI-generated profile"', 'AI-generated profile']) {
    const result = report({ ...photo, category: 'profile', original, confirmed: true });
    assert.equal(outcomes(result)[0], 3, original);
    assert.ok(result.evidence.every(item => item.direction === 'unknown'), original);
  }
});

test('M3 補充證據經報告入口可達五級，重複同衝突會降級', () => {
  const entry = (id, kind, source, group, description) => ({ id, kind, source, group, description, confirmed: true });
  const ai = { ...entry('official', 'official', 'https://www.instagram.com/example/', 'Instagram', 'AI-generated profile'),
    screenshotId: 'profile', handle: 'example' };
  const creator = entry('creator', 'creator', 'https://example.org/about', '創作者網站', '此人物由 AI 生成');
  const activity = entry('activity', 'activity', 'https://events.example/person', '主辦方', '主辦方記錄同一人物出席活動');
  const identity = entry('identity', 'identity', 'https://interview.example/person', '訪問機構', '有可核實嘅訪問紀錄確認身份');
  const level = (...supplements) => reportFor({ id: 'test', createdAt: 0, link, sources: [{ id: 'profile', category: 'profile', verifiedHandle: 'example' }], supplements }).subjects[0].level;
  assert.deepEqual([level(activity, identity), level(activity), level(), level(ai), level(ai, creator)], [1, 2, 3, 4, 5]);
  assert.equal(level(ai, { ...creator, screenshotId: 'profile', handle: 'example' }), 4);
  assert.equal(level(ai, { ...creator, confirmed: false }), 4);
  assert.equal(level(ai, { ...creator, description: 'This character is fictional' }), 4);
  assert.equal(level(ai, { ...creator, description: 'Not an AI-generated profile' }), 4);
  assert.equal(level(ai, identity), 3);
});

test('M4 NAI 同未確認 OCR 只列為待核實', () => {
  const result = report(photo, { id: 'nai', category: 'nai', original: 'AI or NAI Result: NAI', target: photo.id },
    { id: 'profile', category: 'profile', original: 'AI Creator' });
  assert.ok(result.evidence.every(item => item.direction === 'unknown'));
  assert.equal(result.evidence.find(item => item.sourceId === 'nai').subjectId, photo.id);
});

test('M5 重設會清空待處理檔案、預覽及檔案掣，忙碌中拒絕切換', async () => {
  const { caseSession } = await import('../src/case-session.js');
  const revoked = [];
  const input = { value: 'old.jpg' };
  const session = caseSession(input, url => revoked.push(url));
  session.pending.push('old.jpg');
  session.previews.set('old', 'blob:old');
  assert.equal(session.begin(), true);
  assert.equal(session.reset(), false);
  assert.equal(session.pending.length, 1);
  session.end();
  assert.equal(session.reset(), true);
  assert.deepEqual([session.pending.length, session.previews.size, input.value, revoked], [0, 0, '', ['blob:old']]);
});

test('M6 資料庫寫入前只保存必要資料，重開仍有證據摘要', async () => {
  const { saveReport } = await import('../src/database.js');
  const result = report({ ...photo, name: '私人檔名.jpg', category: 'profile',
    original: 'AI Creator\nprivate@example.org', corrected: 'AI Creator\n私人留言', lines: [{ text: '私人留言' }] });
  const store = new Map();
  await saveReport(result, async (mode, operation) => operation({ put: value => store.set(value.id, structuredClone(value)) }));
  const persisted = store.get(result.id);
  assert.doesNotMatch(JSON.stringify(persisted), /私人檔名|private@example\.org|私人留言|"lines"|"corrected"/);
  assert.equal(reportFor(persisted).evidence.some(item => item.originalText === 'AI Creator'), true);
});
