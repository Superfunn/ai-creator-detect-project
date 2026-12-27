import { Context, Reader, createC2pa } from '@contentauth/c2pa-web';
import wasmSrc from '@contentauth/c2pa-web/resources/c2pa.wasm?url';
import { describeManifest } from './manifest-evidence.js';

const context = new Context({
  verify: { verifyTrust: true, remoteManifestFetch: false, ocspFetch: false },
});
let sdk;

export async function credentials(file) {
  let reader;
  try {
    sdk ??= Promise.resolve().then(() => createC2pa({ wasmSrc })).catch(error => {
      sdk = undefined;
      throw error;
    });
    reader = await Reader.fromBlob(await sdk, file.type, file, context);
    if (!reader) return { state: '未發現內容憑證', types: [] };
    const store = await reader.manifestStore();
    return describeManifest(store);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const states = {
      JumbfNotFound: '未發現內容憑證',
      UnsupportedType: '格式不支援',
      RemoteManifestFetch: '外部憑證未讀取',
      RemoteManifestUrl: '外部憑證未讀取',
    };
    const code = /^C2pa\(([A-Za-z]+)(?=\)|\()/.exec(message)?.[1];
    return { state: Object.hasOwn(states, code) ? states[code] : '未能檢查內容憑證', types: [] };
  } finally {
    await reader?.free();
  }
}

