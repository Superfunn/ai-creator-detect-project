const supportedTypes = new Set([
  'trainedAlgorithmicMedia', 'compositeWithTrainedAlgorithmicMedia', 'digitalCapture',
]);
export function describeManifest(store) {
  const manifest = store.manifests?.[store.active_manifest];
  if (!manifest && !store.active_manifest && !store.validation_state) {
    return { state: '未發現內容憑證', types: [] };
  }
  const types = new Set();
  for (const assertion of manifest?.assertions ?? []) {
    if (!/^c2pa\.actions(?:\.v\d+)?$/.test(assertion.label)) continue;
    for (const action of assertion.data?.actions ?? []) {
      if (!['c2pa.created', 'c2pa.placed', 'c2pa.opened', 'c2pa.edited'].includes(action.action)) continue;
      const type = action.digitalSourceType?.match(/^https?:\/\/cv\.iptc\.org\/newscodes\/digitalsourcetype\/(\w+)$/)?.[1];
      if (!supportedTypes.has(type)) continue;
      if (type === 'digitalCapture' && action.action !== 'c2pa.created') continue;
      types.add(type === 'trainedAlgorithmicMedia' && action.action !== 'c2pa.created'
        ? 'compositeWithTrainedAlgorithmicMedia' : type);
    }
  }
  const failures = store.validation_results?.activeManifest?.failure ?? store.validation_status ?? [];
  const failed = store.validation_state === 'Invalid' ||
    failures.some(({ code }) => !/^(?:signingCredential\.untrusted|timeStamp\.untrusted)$/.test(code));
  const trusted = Boolean(manifest) && store.validation_state === 'Trusted' && !failures.length;
  let state = '未能檢查內容憑證';
  if (failed) state = '憑證驗證失敗';
  else if (trusted) state = '已驗證來源';
  else if (manifest && store.validation_state === 'Valid') state = '有來源聲明，信任未核實';
  return {
    state,
    detail: failures.map(({ code }) => code).join('、'),
    types: failed ? [] : [...types],
    trusted,
  };
}
