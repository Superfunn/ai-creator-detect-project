import { instagram, classify, categories } from './evidence.js';
import { hasAccountSubject, reportFor } from './report.js';
import { records, saveReport } from './database.js';

import { caseForLink, caseSession } from './case-session.js';
import { accountHandle, confirmedAccount, evidenceURL, screenshotAccount, screenshotAccountLevel, supplementKinds, unverifiedAccount } from './supplements.js';

const byId = id => document.getElementById(id);
const progress = byId('progress');
const output = byId('report');
const fileInput = byId('files');
const linkInput = byId('link');
const form = byId('input');
const urlTypes = { profile: 'Instagram 帳號', post: 'Instagram 帖文', reel: 'Instagram Reel',
  unresolved: '未能喺本機解析呢條 Instagram 連結', invalid: '請輸入有效嘅 Instagram 連結' };
const levels = ['有充分證據支持真人', '較似真人', '未能判斷', '較似 AI 生成', '高度懷疑 AI 生成'];
const timestamp = value => new Intl.DateTimeFormat('zh-HK', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Hong_Kong',
}).format(value);
let current;
const session = caseSession(fileInput, url => URL.revokeObjectURL(url));
const { pending, previews } = session;
const nav = document.querySelector('nav');

function openCase(report) {
  if (!session.reset()) return false;
  current = report && { ...report, accountIdentity: confirmedAccount(report) };
  showPending();
  linkInput.value = report?.link?.url ?? '';
  linkInput.dispatchEvent(new Event('input'));
  output.replaceChildren();
  progress.textContent = '';
  showResultLayout(Boolean(report));
  if (report) render();
  else window.scrollTo(0, 0);
  return true;
}

function element(tag, text, attributes = {}) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function button(text, handler, className = '') {
  const node = element('button', text, { type: 'button', class: className });
  node.addEventListener('click', handler);
  return node;
}

function external(text, url) {
  return element('a', text, { href: url, target: '_blank', rel: 'noopener noreferrer' });
}

function freePreview(id) {
  if (previews.has(id)) URL.revokeObjectURL(previews.get(id));
  previews.delete(id);
}

function showPending() {
  byId('file-info').textContent = pending.length ? '已加入 ' + pending.length + ' 張圖片' : '支援單張或多張圖片';
  byId('upload-label').textContent = pending.length ? '加入更多圖片' : '加入圖片或截圖';
  byId('pending').replaceChildren(...pending.map((file, index) => {
    const row = element('div', undefined, { class: 'row' });
    row.append(element('span', file.name + (file.size >= 20 * 1024 * 1024 ? '（大檔案，處理需時）' : '')), button('移除', () => {
      pending.splice(index, 1);
      showPending();
    }));
    return row;
  }));
}

linkInput.addEventListener('input', () => {
  const link = instagram(linkInput.value);
  byId('link-info').textContent = link ? urlTypes[link.type] + (link.handle ? ' · @' + link.handle : '') : '';
  linkInput.setAttribute('aria-invalid', String(link?.type === 'invalid'));
});
fileInput.addEventListener('change', () => {
  pending.push(...fileInput.files);
  fileInput.value = '';
  showPending();
});

async function fingerprint(file) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function analyse(event) {
  event.preventDefault();
  const link = instagram(linkInput.value);
  const previous = caseForLink(current, link);
  if (link?.type === 'invalid' || (!link && !pending.length && !previous?.sources.length)) {
    progress.textContent = link ? urlTypes.invalid : '請先加入連結或圖片。';
    return;
  }
  if (!session.begin()) return;
  const original = current;
  const files = [...pending];
  if (!previous) for (const id of previews.keys()) freePreview(id);
  output.inert = nav.inert = true;
  const sources = [...(previous?.sources ?? [])];
  const seen = new Set(sources.map(source => source.id));
  let worker;
  let ocr;
  let c2pa;
  let skipped = 0;
  let position = 0;
  for (const field of form.querySelectorAll('button,input')) field.disabled = true;
  try {
    for (const file of files) {
      position++;
      let id;
      try {
        id = await fingerprint(file);
      } catch {
        sources.push({ id: crypto.randomUUID(), name: file.name, category: 'photo',
          error: '未能讀取呢個檔案。可以試用較細嘅圖片。' });
        continue;
      }
      if (seen.has(id)) {
        skipped++;
        if (!previews.has(id) && /^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)) {
          previews.set(id, URL.createObjectURL(file));
        }
        continue;
      }
      seen.add(id);
      const source = { id, name: file.name, category: 'photo' };
      sources.push(source);
      if (/\.(?:heic|heif)$/i.test(file.name) || /image\/hei[cf]/.test(file.type)) {
        source.error = '暫未支援 HEIC／HEIF，請轉做 JPEG 或 PNG。';
        source.credentials = { state: '格式不支援', types: [] };
        continue;
      }
      if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)) {
        source.error = '格式不支援，請加入 JPEG、PNG、WebP、GIF 或 AVIF。';
        continue;
      }
      try {
        const bitmap = await createImageBitmap(file);
        bitmap.close();
        previews.set(id, URL.createObjectURL(file));
      } catch {
        source.error = '未能打開圖片，檔案可能已損壞。';
        continue;
      }
      progress.textContent = '第 ' + position + '／' + files.length + ' 張：正在檢查內容憑證';
      try {
        c2pa ??= await import('./credentials.js');
        source.credentials = await c2pa.credentials(file);
      } catch {
        source.credentials = { state: '未能檢查內容憑證', types: [] };
      }
      progress.textContent = '正在準備文字辨識';
      try {
        ocr ??= await import('./ocr.js');
        worker ??= await ocr.openOcr(message => {
          const percent = Math.round((message.progress ?? 0) * 100);
          const phase = message.status === 'recognizing text' ? '正在辨識文字' : '正在準備文字辨識';
          progress.textContent = '第 ' + position + '／' + files.length + ' 張 · ' + phase + ' ' + percent + '%';
        });
        Object.assign(source, await ocr.readText(worker, file));
        source.category = classify(source.original);
      } catch {
        source.error = '文字辨識未完成。你可以手動輸入圖片上顯示嘅文字。';
      }
    }
    if (current !== original) return;
    current = { id: previous?.id ?? crypto.randomUUID(), createdAt: previous?.createdAt ?? Date.now(),
      version: 1, link, sources, accountIdentity: previous?.accountIdentity, supplements: previous?.supplements ?? [] };
    pending.length = 0;
    showPending();
    render();
    window.scrollTo(0, 0);
    progress.textContent = '';
    if (skipped) {
      output.querySelector('.result-summary').append(
        element('p', '今次已略過 ' + skipped + ' 張重複圖片。', { class: 'subtle result-notice' }));
    }
  } catch {
    progress.textContent = '分析中斷，請重新加入檔案再試。';
  } finally {
    try {
      await worker?.terminate();
    } finally {
      session.end();
      output.inert = nav.inert = false;
      for (const field of form.querySelectorAll('button,input')) field.disabled = false;
    }
  }
}
form.addEventListener('submit', analyse);

function sourceEditor(source, report) {
  const fragment = document.createDocumentFragment();
  const preview = previews.get(source.id);
  if (preview) fragment.append(element('img', undefined, { src: preview, alt: source.name }));
  else fragment.append(element('p', '原圖未保留，可重新加入同一個檔案恢復對照。'));
  if (source.original !== undefined) {
    const raw = element('details');
    raw.append(element('summary', '文字辨識原文 · 引擎信心 ' + Math.round(source.confidence) + '%'),
      element('pre', source.original));
    if (source.lines?.length) {
      const positions = element('details');
      positions.append(element('summary', '文字辨識處理圖座標'), ...source.lines.map(line =>
        element('p', line.text + ' · 圖面座標 ' + [line.box.x0, line.box.y0, line.box.x1, line.box.y1].join('、'), { class: 'breakable' })));
      raw.append(positions);
    }
    fragment.append(raw);
  }
  const edit = element('form', undefined, { class: 'stack editor' });
  const kind = element('select', undefined, { 'aria-label': '圖片分類' });
  for (const [value, label] of Object.entries(categories)) kind.append(element('option', label, { value }));
  kind.value = source.category;
  const text = element('textarea', undefined, { 'aria-label': '修正辨識文字' });
  text.value = source.corrected ?? source.original ?? '';
  const target = element('select', undefined, { 'aria-label': '外部報告對應相片' });
  target.append(element('option', '選擇外部結果對應嘅相片', { value: '' }),
    ...report.sources.filter(item => item.id !== source.id && item.category === 'photo')
      .map(item => element('option', item.name, { value: item.id })));
  target.value = source.target ?? '';
  const targetLabel = field('外部報告對應相片', target);
  const updateTarget = () => { targetLabel.hidden = !['hive', 'nai'].includes(kind.value); };
  updateTarget();
  kind.addEventListener('change', () => {
    updateTarget();
    if (kind.value === 'profile' || source.category === 'profile') {
      const previous = source.category;
      source.category = kind.value;
      delete source.ocrEvidence;
      if (text.value !== (source.corrected ?? source.original ?? '')) source.corrected = text.value;
      if (previous === 'profile') {
        delete source.verifiedHandle;
        current.supplements = current.supplements?.filter(entry => entry.screenshotId !== source.id);
      }
      render();
      byId('source-' + source.id).open = true;
    }
  });
  edit.append(field('圖片分類', kind), field('修正辨識文字', text), targetLabel, element('button', '套用修正', { type: 'submit' }),
    button('移除呢項來源', () => {
      freePreview(source.id);
      current.sources = current.sources.filter(item => item.id !== source.id);
      current.supplements = current.supplements?.filter(entry => entry.screenshotId !== source.id);
      render();
    }, 'danger'));
  edit.addEventListener('submit', event => {
    event.preventDefault();
    if (text.value !== (source.corrected ?? source.original ?? '') || source.category !== kind.value) {
      delete source.ocrEvidence;
      source.corrected = text.value;
    } else if (source.ocrEvidence) {
      for (const item of source.ocrEvidence.filter(item => item.sourceType === '外部結果')) {
        item.subjectId = target.value || source.id;
      }
    }
    source.category = kind.value;
    source.target = target.value;
    render();
  });
  fragment.append(edit);
  return fragment;
}

function field(title, control) {
  const label = element('label', title, { class: 'stack' });
  label.append(control);
  return label;
}

function supplementEditor(report) {
  const details = element('details', undefined, { class: 'panel editor' });
  details.append(element('summary', '補充證據'));
  const edit = element('form', undefined, { class: 'stack' });
  const kind = element('select');
  for (const [value, item] of Object.entries(supplementKinds)) kind.append(element('option', item.title, { value }));
  const source = element('input', undefined, { type: 'url', required: '', maxlength: '1024', placeholder: 'https://' });
  const description = element('textarea', undefined, { required: '', maxlength: '400' });
  const group = element('input', undefined, { required: '', maxlength: '80' });
  const confirmed = element('input', undefined, { type: 'checkbox' });
  const label = element('label');
  label.append(confirmed, '已核對來源、原文同所屬帳號');
  const status = element('p', '', { role: 'status' });
  const screenshots = report.sources.filter(item => item.category === 'profile');
  const original = element('select');
  original.append(element('option', '選擇個人頁截圖', { value: '' }),
    ...screenshots.map(item => element('option', item.name, { value: item.id })));
  if (screenshots.length === 1) original.value = screenshots[0].id;
  const handle = element('input', undefined, { type: 'text', maxlength: '31',
    placeholder: '輸入 Instagram 帳號名稱', autocapitalize: 'none', spellcheck: 'false' });
  const matched = element('input', undefined, { type: 'checkbox' });
  const matchedLabel = element('label');
  matchedLabel.append(matched, '已對照截圖，確認帳號名稱正確');
  const suggestion = element('p');
  const manualPrompt = element('p', '請對照原圖，輸入截圖頂部顯示嘅 Instagram 帳號名稱。');
  const unavailablePrompt = element('p', unverifiedAccount);
  const unavailable = element('div', '截圖冇顯示帳號名稱？');
  unavailable.append(button('保持待核實', () => {
    const item = selected();
    item.accountUnavailable = true;
    delete item.verifiedHandle;
    for (const entry of current.supplements ?? []) {
      if (entry.screenshotId === item.id) entry.confirmed = false;
    }
    render(true);
  }));
  const officialCheck = element('input', undefined, { type: 'checkbox' });
  const officialText = element('span');
  const officialLabel = element('label');
  officialLabel.append(officialCheck, officialText);
  const fieldErrors = new Map();
  const withError = (label, control, name, requiredMessage) => {
    const id = 'supplement-error-' + name;
    const error = element('p', '', { id, class: 'error', hidden: '' });
    const wrapper = element('div', undefined, { class: 'stack' });
    wrapper.append(label, error);
    const showError = (message = '') => {
      error.textContent = message;
      error.hidden = !message;
      if (message) {
        control.setAttribute('aria-invalid', 'true');
        control.setAttribute('aria-describedby', id);
      } else {
        control.removeAttribute('aria-invalid');
        control.removeAttribute('aria-describedby');
      }
    };
    fieldErrors.set(control, showError);
    control.addEventListener('input', () => showError());
    if (requiredMessage) {
      control.addEventListener('invalid', () => showError(requiredMessage));
    }
    return wrapper;
  };
  const originalField = withError(field('原始個人頁截圖', original), original, 'screenshot', '請選擇原始個人頁截圖。');
  const accountField = field('確認所屬帳號', handle);
  const urlField = withError(field('來源網址', source), source, 'url', '請填寫有效嘅 HTTPS 來源網址。');
  const descriptionField = withError(field('必要原文或描述', description), description, 'description', '請填寫必要原文或描述。');
  const groupField = withError(field('獨立來源組別', group), group, 'group', '請填寫獨立來源組別。');
  const matchedField = withError(matchedLabel, matched, 'matched');
  const officialField = withError(officialLabel, officialCheck, 'official');
  const accountError = '請核對截圖同今次分析嘅帳號。要分析另一個帳號，請撳「開始新分析」。';
  const guidance = element('p', undefined, { class: 'subtle' });
  const preview = element('img', undefined, { alt: '所選原始個人頁截圖' });
  const selected = () => screenshots.find(item => item.id === original.value);
  const bind = () => {
    const item = selected();
    const value = accountHandle(handle.value);
    const existing = confirmedAccount(report);
    if (!item || item.accountUnavailable || !previews.has(item.id) || !value || (existing && value !== existing)) return;
    current.accountIdentity = value;
    if (item.verifiedHandle !== value) {
      item.verifiedHandle = value;
      current.supplements = current.supplements?.filter(entry => entry.screenshotId !== item.id || entry.handle === value);
    }
    return value;
  };
  const refresh = () => {
    const official = kind.value === 'official';
    const item = selected();
    const url = previews.get(item?.id);
    const value = accountHandle(handle.value);
    const level = item && screenshotAccountLevel(item);
    const canCheck = Boolean(url && value && level !== 3);
    originalField.hidden = !official && Boolean(report.link?.type === 'profile');
    const showAccount = !originalField.hidden && Boolean(item);
    accountField.hidden = !showAccount || level === 3;
    manualPrompt.hidden = !showAccount || level !== 2;
    unavailable.hidden = manualPrompt.hidden;
    unavailablePrompt.hidden = !showAccount || level !== 3;
    suggestion.hidden = accountField.hidden || level !== 1 || !value;
    suggestion.textContent = value ? '所屬帳號：@' + value + (item?.verifiedHandle === value ? '（已核實）' : '') : '';
    preview.hidden = !url || originalField.hidden;
    if (url) preview.src = url;
    matchedField.hidden = accountField.hidden;
    matched.disabled = !canCheck;
    matched.checked = item?.verifiedHandle === value && Boolean(value);
    officialField.hidden = !official || !canCheck;
    officialCheck.checked = false;
    officialText.textContent = '已對照原圖，確認 @' + (value ?? '') + ' 顯示 Instagram 官方 AI 人物標籤。';
    urlField.hidden = groupField.hidden = label.hidden = official;
    source.required = group.required = !official;
    original.required = official && screenshots.length > 0;
    status.textContent = '';
    for (const showError of fieldErrors.values()) showError();
    guidance.textContent = official
      ? '請抄錄官方標籤原文。簡介自行輸入嘅字句、否定句同引用，唔可以當成官方標籤。'
      : '同一來源嘅轉載請填同一組別。創作者聲明請填明確表明人物由 AI 生成嘅一句原文。';
  };
  const selectScreenshot = () => {
    const { verified, suggestion } = screenshotAccount(selected() ?? {});
    handle.value = verified ?? suggestion ?? '';
    refresh();
  };
  original.addEventListener('change', selectScreenshot);
  kind.addEventListener('change', refresh);
  handle.addEventListener('input', refresh);
  matched.addEventListener('change', () => {
    if (matched.checked && !bind()) {
      matched.checked = false;
      fieldErrors.get(matched)(accountError);
      return;
    }
    if (!matched.checked) {
      const item = selected();
      delete item.verifiedHandle;
      for (const entry of current.supplements ?? []) {
        if (entry.screenshotId === item.id) entry.confirmed = false;
      }
    }
    render(true);
  });
  selectScreenshot();
  edit.append(field('證據類別', kind), originalField, preview, manualPrompt, accountField, suggestion, matchedField, unavailable, unavailablePrompt,
    urlField, descriptionField, groupField, label, officialField, guidance,
    element('button', '加入證據', { type: 'submit' }), status);
  edit.addEventListener('submit', event => {
    event.preventDefault();
    const official = kind.value === 'official';
    const url = evidenceURL(source.value);
    for (const showError of fieldErrors.values()) showError();
    if (!description.value.trim() || (official ? !selected() : !url || !group.value.trim())) {
      if (official && !selected()) fieldErrors.get(original)('請選擇原始個人頁截圖。');
      if (!official && !url) fieldErrors.get(source)('請填寫有效嘅 HTTPS 來源網址。');
      if (!description.value.trim()) fieldErrors.get(description)(official ? '請填寫標籤原文。' : '請填寫必要原文或描述。');
      if (!official && !group.value.trim()) fieldErrors.get(group)('請填寫獨立來源組別。');
      edit.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }
    const verified = official && officialCheck.checked ? bind() : undefined;
    if (official && officialCheck.checked && !verified) {
      fieldErrors.get(officialCheck)(accountError);
      officialCheck.focus();
      return;
    }
    const existing = confirmedAccount(report);
    current.supplements ??= [];
    current.supplements.push({ id: crypto.randomUUID(), kind: kind.value, source: official ? undefined : url,
      screenshotId: official ? selected().id : undefined,
      handle: verified ?? (official ? selected().verifiedHandle : existing),
      description: description.value.trim(), group: official ? selected().id : group.value.trim(),
      confirmed: official ? Boolean(verified) : confirmed.checked });
    render(true);
  });
  details.append(edit);
  return details;
}

function showResultLayout(hasResult) {
  byId('home-heading').hidden = hasResult;
  const details = byId('analysis-data');
  details.querySelector('summary').hidden = !hasResult;
  details.open = !hasResult;
}

function disclosure(title, count) {
  if (count === 0) {
    const empty = element('p', undefined, { class: 'disclosure-row empty-group' });
    empty.append(element('span', title), element('span', '0', { class: 'subtle disclosure-count' }));
    return empty;
  }
  const details = element('details', undefined, { class: 'report-group' });
  const summary = element('summary', title);
  if (count !== undefined) {
    summary.className = 'disclosure-row';
    summary.replaceChildren(element('span', title),
      element('span', String(count), { class: 'subtle disclosure-count' }));
  }
  details.append(summary);
  return details;
}

function verdict(subject) {
  const label = levels[subject.level - 1];
  const reason = element('p', undefined, { class: 'result-reason' });
  for (const part of subject.reason.split(/(弱線索|線索)/)) {
    reason.append(/線索$/.test(part) ? element('span', part, { class: 'unbroken' }) : part);
  }
  return [element('p', label, { class: 'result-verdict' + (label === '未能判斷' ? ' unbroken' : '') }), reason];
}

output.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#source-"]');
  if (!link) return;
  for (let node = byId(link.hash.slice(1)); node && node !== output; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true;
  }
});

const printDisclosures = new Set();
window.addEventListener('beforeprint', () => {
  for (const details of output.querySelectorAll('details:not([open])')) {
    printDisclosures.add(details);
    details.open = true;
  }
});
window.addEventListener('afterprint', () => {
  for (const details of printDisclosures) details.open = false;
  printDisclosures.clear();
});

function render(openSupplements = false) {
  const report = reportFor(current);
  output.replaceChildren();
  if (!byId('home-heading').hidden) showResultLayout(true);
  const images = report.subjects.filter(subject => subject.type === 'image');
  const primary = report.subjects.find(subject => subject.type === 'account')
    ?? report.subjects.find(subject => subject.type === 'post')
    ?? (images.length === 1 ? images[0] : undefined);
  const summary = element('section', undefined, { class: 'panel result-summary' });
  output.append(element('h1', '分析結果'), summary);
  if (primary) {
    summary.append(element('h2', primary.title, { class: 'breakable card-title' }), ...verdict(primary));
  } else if (!report.subjects.length) {
    summary.append(element('p', '未能判斷。請補充圖片或可解析嘅連結。'));
  }
  if (images.length) summary.append(element('p', '已分析 ' + images.length + ' 張圖片', { class: 'subtle' }));
  const meta = element('p', undefined, { class: 'result-meta' });
  meta.append(element('span', timestamp(report.createdAt)), element('span', '香港時間', { class: 'unbroken' }));
  summary.append(meta);
  for (const item of report.evidence.filter(item => item.direction === 'unknown' && item.claim === '個人頁身份線索待核實')) {
    const clue = element('section', undefined, { class: 'featured-clue' });
    clue.append(element('h3', item.claim));
    if (item.originalText) {
      const original = element('pre', item.originalText, { class: 'clue-original' });
      if (item.originalText.length > 80 || /[\r\n]/.test(item.originalText)) {
        const raw = disclosure('證據原文');
        raw.append(original);
        clue.append(raw);
      } else {
        clue.append(original);
      }
    }
    clue.append(element('p', (item.subjectType === 'account' ? '帳號身份' : '圖片') + ' · ' + item.verification,
      { class: 'subtle' }));
    output.append(clue);
  }
  output.append(element('h2', '證據摘要', { class: 'evidence-heading' }));
  const actions = element('div', undefined, { class: 'row' });
  const saveStatus = element('p', undefined, { class: 'subtle save-status', role: 'status' });
  actions.append(button('保存報告', async () => {
    try {
      await saveReport(report);
      if (current?.id === report.id && !session.busy) saveStatus.textContent = '報告已保存在呢個瀏覽器。';
    } catch {
      if (current?.id === report.id && !session.busy) saveStatus.textContent = '瀏覽器未能保存報告。';
    }
  }, 'primary'), saveStatus, button('列印／儲存 PDF', () => window.print()), button('開始新分析', () => openCase()));
  for (const [direction, title] of [['ai', '支持 AI 嘅證據'], ['human', '支持真人或拍攝來源嘅證據'],
    ['unknown', '未能核實']]) {
    const entries = report.evidence.filter(item => item.direction === direction);
    const section = disclosure(title, entries.length);
    for (const item of entries) {
      const evidence = element('article', undefined, { class: 'evidence' });
      const source = report.sources.find(source => source.id === item.sourceId);
      const supplement = report.supplements?.find(entry => entry.id === item.sourceId);
      const subject = report.subjects.find(entry => entry.id === item.subjectId && entry.type === item.subjectType);
      const scope = item.subjectType === 'account' ? '帳號身份' : item.subjectType === 'post' ? '帖文' : '圖片';
      const anchor = element('a', source?.name ?? (supplement ? '補充證據來源' : 'Instagram 連結'),
        { href: '#source-' + item.sourceId, class: 'source-link' });
      evidence.append(element('h3', item.claim), element('p',
        scope + (subject ? ' · ' + subject.title : '') + ' · ' + item.sourceType + ' · ' + ['中立', '弱', '中', '強'][item.strength] + ' · ' + item.verification, { class: 'breakable' }),
      anchor);
      if (item.reason !== item.claim) evidence.append(element('p', item.reason));
      if (item.limitations) evidence.append(element('p', item.limitations));
      if (item.originalText) {
        const raw = element('details');
        raw.append(element('summary', '證據原文'), element('pre', item.originalText));
        evidence.append(raw);
      }
      section.append(evidence);
    }
    output.append(section);
  }
  for (const [title, types] of [['圖片分析', images], ['帖文分析', report.subjects.filter(subject => subject.type === 'post')]]) {
    const remaining = types.filter(subject => subject !== primary);
    if (!remaining.length) continue;
    const group = disclosure(title, remaining.length);
    for (const subject of remaining) {
      const row = element('article', undefined, { class: 'evidence' });
      const source = subject.type === 'image' && report.sources.find(entry => entry.id === subject.id);
      const category = source && categories[source.category];
      row.append(element('h3', category || subject.title, { class: 'breakable' }));
      if (category) row.append(element('p', source.name, { class: 'subtle breakable' }));
      if (subject.type === 'image' && subject.level === primary?.level && subject.reason === primary.reason) {
        row.append(element('p', '判斷同原因與主摘要相同。', { class: 'subtle' }));
      } else {
        row.append(...verdict(subject));
      }
      group.append(row);
    }
    output.append(group);
  }
  const sources = disclosure('原始來源', report.sources.length + (report.supplements?.length ?? 0) + Number(Boolean(report.link?.url)));
  if (report.link?.url) {
    const link = external(report.link.url, report.link.url);
    link.id = 'source-link';
    link.className = 'source-link';
    sources.append(link);
  }
  for (const source of report.sources) {
    const details = element('details', undefined, { id: 'source-' + source.id, class: 'panel' });
    details.append(element('summary', source.name + ' · ' + categories[source.category], { class: 'breakable' }), sourceEditor(source, report));
    sources.append(details);
  }
  for (const entry of report.supplements ?? []) {
    const url = evidenceURL(entry.source ?? '');
    const card = element('article', undefined, { id: 'source-' + entry.id, class: 'panel' });
    const item = report.evidence.find(evidence => evidence.sourceId === entry.id);
    const original = report.sources.find(source => source.id === entry.screenshotId);
    const anchor = original ? element('a', original.name, { href: '#source-' + original.id }) :
      url ? external(url, url) : element('p', '原始截圖未能核對');
    anchor.className = 'source-link';
    card.append(element('h3', item?.claim ?? '補充證據'), anchor,
      element('p', '來源組別 · ' + entry.group + ' · ' + (item?.verification ?? '待確認'), { class: 'breakable' }),
      ...(entry.kind === 'official' && !entry.confirmed ? [] : [button(entry.confirmed ? '取消確認' : '確認來源同身份', () => {
        entry.confirmed = !entry.confirmed;
        render();
      })]),
      button('移除補充證據', () => {
        current.supplements = current.supplements.filter(source => source.id !== entry.id);
        render();
      }, 'danger'));
    sources.append(card);
  }
  const next = element('section');
  next.append(element('h2', '下一步補充資料'), ...(
    report.next.length ? report.next : ['如有更多原始來源，可加入相片或截圖補充分析。']
  ).map(message => element('p', message)));
  output.append(sources);
  if (hasAccountSubject(report)) {
    const editor = supplementEditor(report);
    editor.open = openSupplements === true;
    output.append(editor);
  }
  next.append(element('p', '保存會寫入判斷、來源識別資料同必要證據摘錄，包括你填寫嘅補充證據。完整辨識文字、座標、原圖同檔名留喺今次分析。', { class: 'subtle editor' }), actions);
  output.append(next);
}

async function navigate(page) {
  if (session.busy) return;
  for (const section of document.querySelectorAll('main > section')) section.hidden = section.id !== page;
  for (const tab of document.querySelectorAll('nav button')) {
    if (tab.dataset.page === page) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
  if (page !== 'history') return;
  const list = byId('saved');
  try {
    const saved = await records('readonly', store => store.getAll());
    list.replaceChildren();
    if (!saved.length) list.append(element('p', '未有已保存報告。'));
    for (const report of saved.sort((a, b) => b.createdAt - a.createdAt)) {
      const card = element('article', undefined, { class: 'panel' });
      card.append(element('h2', report.subjects[0]?.title ?? '分析報告', { class: 'breakable card-title' }), element('p', timestamp(report.createdAt), { class: 'result-meta' }));
      const actions = element('div', undefined, { class: 'row' });
      actions.append(
        button('開啟報告', () => {
          if (openCase(report)) navigate('analyse');
        }),
        button('刪除紀錄', async () => {
          if (session.busy || !window.confirm('刪除呢份本機報告？') || !session.begin()) return;
          try {
            await records('readwrite', store => store.delete(report.id));
            session.end();
            if (current?.id === report.id) openCase();
            await navigate('history');
          } catch {
            session.end();
            card.append(element('p', '未能刪除紀錄，請再試。'));
          }
        }, 'danger'));
      card.append(actions);
      list.append(card);
    }
  } catch {
    list.replaceChildren(element('p', '瀏覽器未能讀取本機紀錄。'));
  }
}
document.querySelector('nav').addEventListener('click', event => {
  if (event.target.dataset.page) navigate(event.target.dataset.page);
});

byId('nai').addEventListener('click', () => {
  const link = instagram(linkInput.value);
  if (['post', 'reel'].includes(link?.type) && navigator.clipboard) {
    navigator.clipboard.writeText(link.url).then(
      () => { byId('nai-status').textContent = '已複製 Instagram 連結。'; },
      () => { byId('nai-status').textContent = '未能複製連結，可以手動複製。'; });
  } else {
    byId('nai-status').textContent = '可加入 Instagram 帖文或 Reel 連結，以便複製。';
  }
  window.open('https://www.ai-or-nai.com/', '_blank', 'noopener,noreferrer');
});

const theme = byId('theme');
function appearance(value) {
  if (value === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = value;
}
try { theme.value = localStorage.getItem('creator-theme') ?? 'system'; } catch {}
appearance(theme.value || 'system');
theme.addEventListener('change', () => {
  appearance(theme.value);
  try { localStorage.setItem('creator-theme', theme.value); } catch {}
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(new URL('./sw.js', document.baseURI))
    .then(() => navigator.serviceWorker.ready)
    .then(() => { byId('offline').textContent = '首頁可離線開啟。首次完成圖片分析後，同一部裝置可重用已快取嘅辨識資源。'; })
    .catch(() => { byId('offline').textContent = '未能準備離線資源。'; });
}
