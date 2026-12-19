import { pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

let extractorPromise: Promise<FeatureExtractionPipeline> | undefined;

async function extractor(): Promise<FeatureExtractionPipeline> {
  extractorPromise ??= pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
    dtype: "q8",
  });
  return extractorPromise;
}

/** Local sentence embeddings. The Fireworks Nexus plan does not include the
 * embeddings endpoint, so this keeps semantic retrieval available offline. */
export async function embedLocal(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const model = await extractor();
  const output = await model(texts, { pooling: "mean", normalize: true });
  return output.tolist() as number[][];
}
