import { chunkSize, type Reader } from "../parser/framing";

/** Read a browser File as text. No upload, persistence or network is involved. */
export function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("FileReader returned a non-text result"));
      }
    };
    reader.onerror = () => reject(new Error("FileReader could not read the file"));
    reader.onabort = () => reject(new Error("FileReader was aborted"));
    reader.readAsText(file);
  });
}


// Use bounded slices even where File.stream() is unavailable. The Bob probe
// can reopen the File without retaining the chunks from its first pass.
export function fileReader(file: File): Reader {
  return async function* () {
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      const slice = file.slice(offset, offset + chunkSize);
      const bytes = slice.arrayBuffer ? await slice.arrayBuffer() : await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = reader.onabort = () => reject(new Error());
        reader.readAsArrayBuffer(slice);
      });
      yield new Uint8Array(bytes);
    }
  };
}
