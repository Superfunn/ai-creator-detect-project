import { createWorker, PSM } from 'tesseract.js';

export async function openOcr(logger) {
  const local = path => new URL(path, document.baseURI).href;
  const worker = await createWorker(['eng', 'chi_tra'], 1, {
    logger,
    workerBlobURL: true,
    workerPath: local('./ocr/worker.min.js'),
    corePath: local('./ocr/'),
    langPath: local('./ocr'),
    cacheMethod: 'none',
  });
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  return worker;
}

export async function readText(worker, file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(2, 2200 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  try {
    const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
    const lines = (data.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph =>
      paragraph.lines.map(line => ({ text: line.text, box: line.bbox }))));
    return { original: data.text, confidence: data.confidence, lines, dimensions: [canvas.width, canvas.height] };
  } finally {
    canvas.width = canvas.height = 0;
  }
}
