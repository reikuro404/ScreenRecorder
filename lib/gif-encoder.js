/**
 * Pure JavaScript Animated GIF Encoder
 * Fast, in-browser GIF89a generator with Netscape looping and LZW compression.
 * Zero external binaries or server required.
 */

export class FastGifEncoder {
  constructor(width, height, delayMs = 100) {
    this.width = Math.round(width);
    this.height = Math.round(height);
    this.delayMs = delayMs;
    this.bytes = [];

    this.writeHeader();
  }

  writeByte(b) {
    this.bytes.push(b & 0xff);
  }

  writeBytes(arr) {
    for (let i = 0; i < arr.length; i++) {
      this.bytes.push(arr[i] & 0xff);
    }
  }

  writeU16(val) {
    this.writeByte(val & 0xff);
    this.writeByte((val >> 8) & 0xff);
  }

  writeStr(str) {
    for (let i = 0; i < str.length; i++) {
      this.writeByte(str.charCodeAt(i));
    }
  }

  writeHeader() {
    // 1. Signature & Version
    this.writeStr('GIF89a');

    // 2. Logical Screen Descriptor
    this.writeU16(this.width);
    this.writeU16(this.height);
    this.writeByte(0xF7); // Global Color Table Flag (1), 8 bits/pixel (7), 256 colors (7)
    this.writeByte(0);    // Background Color Index
    this.writeByte(0);    // Pixel Aspect Ratio

    // 3. Global Color Table (256 RGB colors = 768 bytes)
    // 6x6x6 RGB color cube (216 colors)
    for (let r = 0; r < 6; r++) {
      for (let g = 0; g < 6; g++) {
        for (let b = 0; b < 6; b++) {
          this.writeByte(r * 51);
          this.writeByte(g * 51);
          this.writeByte(b * 51);
        }
      }
    }
    // 40 additional gray & skin tones
    for (let i = 0; i < 40; i++) {
      const v = Math.min(255, Math.round((i / 39) * 255));
      this.writeByte(v);
      this.writeByte(v);
      this.writeByte(v);
    }

    // 4. Netscape 2.0 Loop Extension (Infinite Loop)
    this.writeBytes([0x21, 0xFF, 0x0B]);
    this.writeStr('NETSCAPE2.0');
    this.writeBytes([0x03, 0x01, 0x00, 0x00, 0x00]);
  }

  addFrame(rgbaData) {
    // 1. Graphic Control Extension
    const delayHundredths = Math.max(2, Math.round(this.delayMs / 10)); // in 1/100s
    this.writeBytes([0x21, 0xF9, 0x04, 0x04]); // Disposal Method: do not dispose
    this.writeU16(delayHundredths);
    this.writeByte(0); // Transparent color index
    this.writeByte(0); // Terminator

    // 2. Image Descriptor
    this.writeByte(0x2C);
    this.writeU16(0); // Image Left
    this.writeU16(0); // Image Top
    this.writeU16(this.width);
    this.writeU16(this.height);
    this.writeByte(0); // No Local Color Table

    // 3. Color Quantization: Map RGBA to 256 Palette
    const numPixels = this.width * this.height;
    const indexed = new Uint8Array(numPixels);
    for (let i = 0; i < numPixels; i++) {
      const off = i * 4;
      const r = Math.min(5, Math.max(0, Math.round(rgbaData[off] / 51)));
      const g = Math.min(5, Math.max(0, Math.round(rgbaData[off + 1] / 51)));
      const b = Math.min(5, Math.max(0, Math.round(rgbaData[off + 2] / 51)));
      indexed[i] = r * 36 + g * 6 + b;
    }

    // 4. LZW Raster Data Compression
    const minCodeSize = 8;
    this.writeByte(minCodeSize);

    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;
    const maxCode = 4096;

    const dict = new Map();
    const resetDict = () => {
      dict.clear();
      for (let j = 0; j < clearCode; j++) dict.set(String(j), j);
      nextCode = eoiCode + 1;
      codeSize = minCodeSize + 1;
    };
    resetDict();

    const lzwOut = [];
    let curByte = 0;
    let curBits = 0;

    const emitBits = (code, bits) => {
      curByte |= (code << curBits);
      curBits += bits;
      while (curBits >= 8) {
        lzwOut.push(curByte & 0xff);
        curByte >>= 8;
        curBits -= 8;
      }
    };

    emitBits(clearCode, codeSize);

    let prefix = '';
    for (let i = 0; i < indexed.length; i++) {
      const k = indexed[i];
      const key = prefix === '' ? String(k) : prefix + ',' + k;
      if (dict.has(key)) {
        prefix = key;
      } else {
        emitBits(dict.get(prefix), codeSize);
        if (nextCode < maxCode) {
          dict.set(key, nextCode++);
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize++;
          }
        } else {
          emitBits(clearCode, codeSize);
          resetDict();
        }
        prefix = String(k);
      }
    }
    if (prefix !== '') emitBits(dict.get(prefix), codeSize);
    emitBits(eoiCode, codeSize);
    if (curBits > 0) lzwOut.push(curByte & 0xff);

    // 5. Output Sub-Blocks of at most 255 bytes
    for (let i = 0; i < lzwOut.length; i += 255) {
      const chunk = lzwOut.slice(i, i + 255);
      this.writeByte(chunk.length);
      for (let j = 0; j < chunk.length; j++) {
        this.writeByte(chunk[j]);
      }
    }
    this.writeByte(0); // Sub-block terminator
  }

  finalize() {
    this.writeByte(0x3B); // GIF Trailer
    const buf = new Uint8Array(this.bytes);
    return new Blob([buf], { type: 'image/gif' });
  }
}

