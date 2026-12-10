import { createHash } from 'node:crypto';

interface StoredMultipart {
  readonly key: string;
  readonly parts: Map<number, { etag: string; data: Uint8Array }>;
  aborted: boolean;
}

export interface MockR2Controller {
  readonly bucket: R2Bucket;
  readonly objects: Map<string, Uint8Array>;
  readonly multiparts: Map<string, StoredMultipart>;
  failDelete: boolean;
  failPut: boolean;
  failCreateMultipart: boolean;
}

function makeEtag(data: Uint8Array): string {
  return createHash('md5').update(data).digest('hex');
}

function toStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (bytes.byteLength > 0) controller.enqueue(bytes);
      controller.close();
    },
  });
}

export function createMockR2(): MockR2Controller {
  const objects = new Map<string, Uint8Array>();
  const multiparts = new Map<string, StoredMultipart>();
  const ctrl: MockR2Controller = {
    bucket: null as unknown as R2Bucket,
    objects,
    multiparts,
    failDelete: false,
    failPut: false,
    failCreateMultipart: false,
  };

  function makeMultipartHandle(key: string, uploadId: string): R2MultipartUpload {
    return {
      key,
      uploadId,
      async uploadPart(
        partNumber: number,
        value: ArrayBuffer | ArrayBufferView | ReadableStream | string,
      ) {
        if (ctrl.failPut) throw new Error('Simulated R2 uploadPart failure');
        const mp = multiparts.get(uploadId);
        if (!mp || mp.aborted) throw new Error('Multipart upload not found');
        const bytes =
          value instanceof Uint8Array
            ? new Uint8Array(value)
            : new Uint8Array(value as ArrayBuffer);
        const etag = makeEtag(bytes);
        mp.parts.set(partNumber, { etag, data: bytes });
        return { partNumber, etag };
      },
      async abort() {
        const mp = multiparts.get(uploadId);
        if (mp) mp.aborted = true;
      },
      async complete(uploadedParts: R2UploadedPart[]) {
        const mp = multiparts.get(uploadId);
        if (!mp || mp.aborted) throw new Error('Multipart upload not found');
        const ordered = uploadedParts.map((p) => {
          const stored = mp.parts.get(p.partNumber);
          if (!stored || stored.etag !== p.etag) throw new Error('Part mismatch');
          return stored.data;
        });
        const total = ordered.reduce((sum, buf) => sum + buf.byteLength, 0);
        const combined = new Uint8Array(total);
        let offset = 0;
        for (const chunk of ordered) {
          combined.set(chunk, offset);
          offset += chunk.byteLength;
        }
        objects.set(key, combined);
        multiparts.delete(uploadId);
        return { key, size: combined.byteLength, etag: makeEtag(combined) } as unknown as R2Object;
      },
    };
  }

  const bucket = {
    async put(key: string, value: Uint8Array | ArrayBuffer) {
      if (ctrl.failPut) throw new Error('Simulated R2 put failure');
      const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value);
      objects.set(key, bytes);
      return { key, size: bytes.byteLength, etag: makeEtag(bytes) };
    },
    async head(key: string) {
      const data = objects.get(key);
      if (!data) return null;
      return { key, size: data.byteLength, etag: makeEtag(data) };
    },
    async get(key: string, options?: { range?: { offset?: number; length?: number } }) {
      const data = objects.get(key);
      if (!data) return null;
      const offset = options?.range?.offset ?? 0;
      const length = options?.range?.length ?? data.byteLength - offset;
      const slice = data.subarray(offset, offset + length);
      return {
        key,
        size: data.byteLength,
        etag: makeEtag(data),
        body: toStream(slice),
      };
    },
    async delete(key: string) {
      if (ctrl.failDelete) throw new Error('Simulated R2 delete failure');
      objects.delete(key);
    },
    async createMultipartUpload(key: string) {
      if (ctrl.failCreateMultipart) throw new Error('Simulated R2 createMultipartUpload failure');
      const uploadId = `mp-${crypto.randomUUID()}`;
      multiparts.set(uploadId, { key, parts: new Map(), aborted: false });
      return makeMultipartHandle(key, uploadId);
    },
    resumeMultipartUpload(key: string, uploadId: string) {
      return makeMultipartHandle(key, uploadId);
    },
  } as unknown as R2Bucket;

  (ctrl as { bucket: R2Bucket }).bucket = bucket;
  return ctrl;
}
