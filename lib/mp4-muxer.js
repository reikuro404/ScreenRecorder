import { FastGifEncoder } from './gif-encoder.js';

/**
 * Fast, Universal Client-Side MP4 Box Builder & Remuxer
 * Produces 100% standard, non-fragmented ISO MP4 files with H.264 (AVC) video
 * and AAC (mp4a.40.2) audio, fully compatible with WhatsApp, mobile devices,
 * QuickTime, Discord, Instagram, and web browsers.
 */

/**
 * Checks if a Blob or ArrayBuffer is a Fragmented MP4 (fMP4) containing moof boxes.
 */
export async function isFragmentedMp4(blobOrBuffer) {
  try {
    let u8;
    if (blobOrBuffer instanceof Uint8Array) {
      u8 = blobOrBuffer;
    } else if (blobOrBuffer instanceof ArrayBuffer) {
      u8 = new Uint8Array(blobOrBuffer);
    } else if (blobOrBuffer instanceof Blob) {
      const slice = blobOrBuffer.slice(0, Math.min(131072, blobOrBuffer.size));
      const buf = await slice.arrayBuffer();
      u8 = new Uint8Array(buf);
    } else {
      return false;
    }

    if (u8.length < 16) return false;

    // Check for 'ftyp' at bytes 4..7
    const isFtyp = u8[4] === 0x66 && u8[5] === 0x74 && u8[6] === 0x79 && u8[7] === 0x70;
    if (!isFtyp) return false;

    // Search for 'moof' tag
    for (let i = 0; i < u8.length - 4; i++) {
      if (u8[i] === 0x6d && u8[i+1] === 0x6f && u8[i+2] === 0x6f && u8[i+3] === 0x66) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Helper to build an ISO BMFF box: [4-byte size][4-byte type][contents...]
 */
function makeBox(type, ...payloads) {
  let len = 8;
  for (const p of payloads) {
    if (!p) continue;
    len += p.byteLength || p.length;
  }
  const out = new Uint8Array(len);
  new DataView(out.buffer).setUint32(0, len, false);
  out.set(new TextEncoder().encode(type), 4);
  let off = 8;
  for (const p of payloads) {
    if (!p) continue;
    out.set(p instanceof Uint8Array ? p : new Uint8Array(p), off);
    off += p.byteLength || p.length;
  }
  return out;
}

function u16(val) {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, val, false);
  return b;
}

function u32(val) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, val, false);
  return b;
}

/**
 * De-fragments and remuxes an fMP4 (from Chrome's MediaRecorder) into a standard,
 * faststart, non-fragmented ISO MP4.
 * - Extracts native H.264 video and native AAC audio without transcoding.
 * - Slices by start/end time if trimmed.
 * - Ensures even dimensions and proper faststart (moov before mdat).
 * - Instant execution (typically 10-50ms).
 */
export async function remuxFmp4ToStandardMp4(blobOrBuffer, options = {}, onProgress = () => {}) {
  onProgress(10, 'Analyzing recording fragments...');

  let buffer;
  if (blobOrBuffer instanceof ArrayBuffer) {
    buffer = blobOrBuffer;
  } else if (blobOrBuffer instanceof Uint8Array) {
    buffer = blobOrBuffer.buffer.slice(blobOrBuffer.byteOffset, blobOrBuffer.byteOffset + blobOrBuffer.byteLength);
  } else if (blobOrBuffer instanceof Blob) {
    buffer = await blobOrBuffer.arrayBuffer();
  } else {
    throw new Error('Unsupported input format for remuxing');
  }

  const view = new DataView(buffer);
  const u8 = new Uint8Array(buffer);

  function readBoxes(start, end) {
    const boxes = [];
    let pos = start;
    while (pos + 8 <= end) {
      let size = view.getUint32(pos, false);
      const type = String.fromCharCode(u8[pos+4], u8[pos+5], u8[pos+6], u8[pos+7]);
      if (size === 1) {
        size = Number(view.getBigUint64(pos + 8, false));
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < 8 || pos + size > end) break;
      boxes.push({ type, size, pos, payloadPos: pos + 8 });
      pos += size;
    }
    return boxes;
  }

  const root = readBoxes(0, buffer.byteLength);
  const moovBox = root.find(b => b.type === 'moov');
  if (!moovBox) {
    throw new Error('No moov box found in recording fragments');
  }

  const moovChildren = readBoxes(moovBox.payloadPos, moovBox.pos + moovBox.size);
  const traks = moovChildren.filter(b => b.type === 'trak');

  const tracks = {};
  for (const trak of traks) {
    const trakChildren = readBoxes(trak.payloadPos, trak.pos + trak.size);
    const tkhd = trakChildren.find(b => b.type === 'tkhd');
    const mdia = trakChildren.find(b => b.type === 'mdia');
    if (!tkhd || !mdia) continue;

    const mdiaChildren = readBoxes(mdia.payloadPos, mdia.pos + mdia.size);
    const mdhd = mdiaChildren.find(b => b.type === 'mdhd');
    const hdlr = mdiaChildren.find(b => b.type === 'hdlr');
    const minf = mdiaChildren.find(b => b.type === 'minf');
    if (!mdhd || !hdlr || !minf) continue;

    const minfChildren = readBoxes(minf.payloadPos, minf.pos + minf.size);
    const stbl = minfChildren.find(b => b.type === 'stbl');
    if (!stbl) continue;

    const stblChildren = readBoxes(stbl.payloadPos, stbl.pos + stbl.size);
    const stsd = stblChildren.find(b => b.type === 'stsd');
    if (!stsd) continue;

    const tkhdVer = u8[tkhd.payloadPos];
    const trackId = view.getUint32(tkhd.pos + (tkhdVer === 1 ? 28 : 20), false);
    let width = view.getUint32(tkhd.pos + tkhd.size - 8, false) >> 16;
    let height = view.getUint32(tkhd.pos + tkhd.size - 4, false) >> 16;
    // Crucial for WhatsApp compatibility: dimensions must be even numbers
    width = width - (width % 2);
    height = height - (height % 2);

    const mdhdVer = u8[mdhd.payloadPos];
    const timescale = view.getUint32(mdhd.pos + (mdhdVer === 1 ? 28 : 20), false);

    const handlerType = String.fromCharCode(
      u8[hdlr.payloadPos + 8], u8[hdlr.payloadPos + 9],
      u8[hdlr.payloadPos + 10], u8[hdlr.payloadPos + 11]
    );

    tracks[trackId] = {
      trackId,
      handlerType,
      timescale: timescale || (handlerType === 'vide' ? 90000 : 48000),
      width,
      height,
      stsdBox: u8.slice(stsd.pos, stsd.pos + stsd.size),
      samples: [],
      defaultSampleDuration: 0,
      defaultSampleSize: 0,
      defaultSampleFlags: 0
    };
  }

  onProgress(30, 'Extracting media frames...');

  // Parse all moof fragments and collect samples
  for (const boxItem of root) {
    if (boxItem.type !== 'moof') continue;
    const moofChildren = readBoxes(boxItem.payloadPos, boxItem.pos + boxItem.size);
    const trafBoxes = moofChildren.filter(b => b.type === 'traf');

    for (const traf of trafBoxes) {
      const trafChildren = readBoxes(traf.payloadPos, traf.pos + traf.size);
      const tfhd = trafChildren.find(b => b.type === 'tfhd');
      const trun = trafChildren.find(b => b.type === 'trun');
      if (!tfhd || !trun) continue;

      const tfhdFlags = (u8[tfhd.payloadPos+1]<<16) | (u8[tfhd.payloadPos+2]<<8) | u8[tfhd.payloadPos+3];
      const trackId = view.getUint32(tfhd.payloadPos + 4, false);
      const track = tracks[trackId];
      if (!track) continue;

      let tfhdOff = tfhd.payloadPos + 8;
      let baseDataOffset = boxItem.pos;
      if (tfhdFlags & 0x000001) { // base-data-offset-present
        baseDataOffset = Number(view.getBigUint64(tfhdOff, false));
        tfhdOff += 8;
      }
      if (tfhdFlags & 0x000002) { // sample-description-index-present
        tfhdOff += 4;
      }
      let defDur = track.defaultSampleDuration;
      if (tfhdFlags & 0x000008) { // default-sample-duration-present
        defDur = view.getUint32(tfhdOff, false);
        tfhdOff += 4;
      }
      let defSize = track.defaultSampleSize;
      if (tfhdFlags & 0x000010) { // default-sample-size-present
        defSize = view.getUint32(tfhdOff, false);
        tfhdOff += 4;
      }
      let defFlags = track.defaultSampleFlags;
      if (tfhdFlags & 0x000020) { // default-sample-flags-present
        defFlags = view.getUint32(tfhdOff, false);
        tfhdOff += 4;
      }

      const trunFlags = (u8[trun.payloadPos+1]<<16) | (u8[trun.payloadPos+2]<<8) | u8[trun.payloadPos+3];
      const sampleCount = view.getUint32(trun.payloadPos + 4, false);
      let trunOff = trun.payloadPos + 8;

      let dataOffset = 0;
      if (trunFlags & 0x000001) { // data-offset-present
        dataOffset = view.getInt32(trunOff, false);
        trunOff += 4;
      }
      let firstFlags = defFlags;
      if (trunFlags & 0x000004) { // first-sample-flags-present
        firstFlags = view.getUint32(trunOff, false);
        trunOff += 4;
      }

      let samplePos = baseDataOffset + dataOffset;
      for (let s = 0; s < sampleCount; s++) {
        let dur = (trunFlags & 0x000100) ? view.getUint32(trunOff, false) : defDur;
        if (trunFlags & 0x000100) trunOff += 4;
        let sz = (trunFlags & 0x000200) ? view.getUint32(trunOff, false) : defSize;
        if (trunFlags & 0x000200) trunOff += 4;
        let flg = (trunFlags & 0x000400) ? view.getUint32(trunOff, false) : (s === 0 && (trunFlags & 0x000004) ? firstFlags : defFlags);
        if (trunFlags & 0x000400) trunOff += 4;
        if (trunFlags & 0x000800) trunOff += 4;

        const sData = u8.slice(samplePos, samplePos + sz);
        samplePos += sz;

        let isKey = false;
        if (track.handlerType === 'vide') {
          if (sData.length > 4) {
            const nalType = sData[4] & 0x1F;
            isKey = (nalType === 5 || nalType === 7); // IDR slice or SPS
          }
          if (!isKey && s === 0 && (trunFlags & 0x000004)) {
            isKey = ((firstFlags & 0x00010000) === 0);
          }
        }

        track.samples.push({
          data: sData,
          duration: dur,
          size: sz,
          isKeyframe: isKey
        });
      }
    }
  }

  onProgress(60, 'Processing audio and video tracks...');

  // Apply trimming if requested
  const hasTrim = (options.startTime !== undefined && options.startTime > 0) ||
                  (options.endTime !== undefined && options.endTime > 0);
  if (hasTrim) {
    const vTrack = Object.values(tracks).find(t => t.handlerType === 'vide');
    if (vTrack && vTrack.samples.length > 0) {
      let vTime = 0;
      const vKeyIndices = [];
      for (let i = 0; i < vTrack.samples.length; i++) {
        vTrack.samples[i].ptsSec = vTime / vTrack.timescale;
        if (vTrack.samples[i].isKeyframe) vKeyIndices.push(i);
        vTime += vTrack.samples[i].duration;
      }

      const startTarget = options.startTime || 0;
      const endTarget = options.endTime || Infinity;

      // Select keyframe at or before startTarget
      let startIdx = 0;
      for (const kIdx of vKeyIndices) {
        if (vTrack.samples[kIdx].ptsSec <= startTarget + 0.05) {
          startIdx = kIdx;
        } else {
          break;
        }
      }

      let endIdx = vTrack.samples.length - 1;
      for (let i = startIdx; i < vTrack.samples.length; i++) {
        if (vTrack.samples[i].ptsSec >= endTarget) {
          endIdx = i;
          break;
        }
      }

      const actualStartSec = vTrack.samples[startIdx].ptsSec;
      const actualEndSec = vTrack.samples[endIdx].ptsSec + (vTrack.samples[endIdx].duration / vTrack.timescale);
      vTrack.samples = vTrack.samples.slice(startIdx, endIdx + 1);

      // Trim audio track to match
      const aTrack = Object.values(tracks).find(t => t.handlerType === 'soun');
      if (aTrack && aTrack.samples.length > 0) {
        let aTime = 0;
        const trimmedAudio = [];
        for (let i = 0; i < aTrack.samples.length; i++) {
          const s = aTrack.samples[i];
          const sec = aTime / aTrack.timescale;
          if (sec >= actualStartSec && sec <= actualEndSec) {
            trimmedAudio.push(s);
          }
          aTime += s.duration;
        }
        aTrack.samples = trimmedAudio;
      }
    }
  }

  // Remove empty tracks
  for (const [tId, t] of Object.entries(tracks)) {
    if (t.samples.length === 0) {
      delete tracks[tId];
    }
  }

  const movieTimescale = 1000;
  let maxMovieDuration = 0;
  for (const t of Object.values(tracks)) {
    t.trackDuration = t.samples.reduce((sum, s) => sum + s.duration, 0);
    const durSec = t.trackDuration / t.timescale;
    t.movieDuration = Math.round(durSec * movieTimescale);
    if (t.movieDuration > maxMovieDuration) maxMovieDuration = t.movieDuration;
  }

  onProgress(80, 'Assembling WhatsApp-compatible faststart MP4...');

  // Sort and interleave samples
  const allSamples = [];
  for (const t of Object.values(tracks)) {
    let curTime = 0;
    for (let i = 0; i < t.samples.length; i++) {
      const s = t.samples[i];
      allSamples.push({
        trackId: t.trackId,
        timeSec: curTime / t.timescale,
        size: s.size,
        data: s.data
      });
      curTime += s.duration;
    }
  }
  allSamples.sort((a, b) => a.timeSec - b.timeSec);

  let curMdatRelOffset = 8;
  const trackSampleOffsets = {};
  for (const t of Object.values(tracks)) trackSampleOffsets[t.trackId] = [];
  for (const s of allSamples) {
    trackSampleOffsets[s.trackId].push(curMdatRelOffset);
    curMdatRelOffset += s.size;
  }

  // Standard ftyp box: compatible with isom, iso2, avc1, mp41, mp42
  const ftyp = makeBox('ftyp',
    new TextEncoder().encode('isom'),
    u32(0x200),
    new TextEncoder().encode('isomiso2avc1mp41')
  );

  function makeMoov(baseOffset) {
    const mvhd = makeBox('mvhd',
      new Uint8Array(4),
      u32(0), u32(0),
      u32(movieTimescale),
      u32(maxMovieDuration),
      u32(0x00010000), // rate 1.0
      u16(0x0100),     // volume 1.0
      new Uint8Array(10),
      u32(0x00010000), u32(0), u32(0),
      u32(0), u32(0x00010000), u32(0),
      u32(0), u32(0), u32(0x40000000),
      new Uint8Array(24),
      u32(Object.keys(tracks).length + 1)
    );

    const traks = [];
    for (const t of Object.values(tracks)) {
      const isVideo = t.handlerType === 'vide';
      const tkhd = makeBox('tkhd',
        new Uint8Array([0, 0, 0, 7]), // enabled | in_movie | in_preview
        u32(0), u32(0),
        u32(t.trackId),
        u32(0),
        u32(t.movieDuration),
        new Uint8Array(8),
        u16(0), u16(0),
        u16(isVideo ? 0 : 0x0100),
        u16(0),
        u32(0x00010000), u32(0), u32(0),
        u32(0), u32(0x00010000), u32(0),
        u32(0), u32(0), u32(0x40000000),
        u32(isVideo ? (t.width << 16) : 0),
        u32(isVideo ? (t.height << 16) : 0)
      );

      const mdhd = makeBox('mdhd',
        new Uint8Array(4),
        u32(0), u32(0),
        u32(t.timescale),
        u32(t.trackDuration),
        u16(0x55c4), // language 'und'
        u16(0)
      );

      const hdlr = makeBox('hdlr',
        new Uint8Array(4),
        u32(0),
        new TextEncoder().encode(t.handlerType),
        new Uint8Array(12),
        new TextEncoder().encode((isVideo ? 'VideoHandler' : 'SoundHandler') + '\0')
      );

      const mhd = isVideo 
        ? makeBox('vmhd', new Uint8Array([0, 0, 0, 1]), u16(0), new Uint8Array(6))
        : makeBox('smhd', new Uint8Array(4), u16(0), u16(0));

      const dinf = makeBox('dinf',
        makeBox('dref', new Uint8Array(4), u32(1), makeBox('url ', new Uint8Array([0, 0, 0, 1])))
      );

      // stts: run-length encoded time-to-sample
      const sttsEntries = [];
      let curD = null, curC = 0;
      for (const s of t.samples) {
        if (curD === null) { curD = s.duration; curC = 1; }
        else if (s.duration === curD) { curC++; }
        else { sttsEntries.push(u32(curC), u32(curD)); curD = s.duration; curC = 1; }
      }
      if (curC > 0) sttsEntries.push(u32(curC), u32(curD));
      const stts = makeBox('stts', new Uint8Array(4), u32(sttsEntries.length / 2), ...sttsEntries);

      // stss: keyframe sync samples for video
      let stss = null;
      if (isVideo) {
        const keyIdx = [];
        for (let i = 0; i < t.samples.length; i++) {
          if (t.samples[i].isKeyframe) keyIdx.push(u32(i + 1));
        }
        if (keyIdx.length > 0) {
          stss = makeBox('stss', new Uint8Array(4), u32(keyIdx.length), ...keyIdx);
        }
      }

      // stsz: individual sample sizes
      const stszEntries = t.samples.map(s => u32(s.size));
      const stsz = makeBox('stsz', new Uint8Array(4), u32(0), u32(t.samples.length), ...stszEntries);

      // stsc: sample to chunk (1 sample per chunk)
      const stsc = makeBox('stsc', new Uint8Array(4), u32(1), u32(1), u32(1), u32(1));

      // stco: absolute chunk file offsets
      const offsets = trackSampleOffsets[t.trackId].map(rel => u32(baseOffset + rel));
      const stco = makeBox('stco', new Uint8Array(4), u32(offsets.length), ...offsets);

      const stblParts = [t.stsdBox, stts];
      if (stss) stblParts.push(stss);
      stblParts.push(stsc, stsz, stco);

      const stbl = makeBox('stbl', ...stblParts);
      const minf = makeBox('minf', mhd, dinf, stbl);
      const mdia = makeBox('mdia', mdhd, hdlr, minf);
      traks.push(makeBox('trak', tkhd, mdia));
    }

    return makeBox('moov', mvhd, ...traks);
  }

  // Faststart: Calculate exact moov size in 2 passes
  const dummyMoov = makeMoov(0);
  const mdatOffset = ftyp.length + dummyMoov.length;
  const moovOutput = makeMoov(mdatOffset);

  let mdatPayloadSize = 0;
  for (const s of allSamples) mdatPayloadSize += s.size;
  const mdatHeader = new Uint8Array(8);
  new DataView(mdatHeader.buffer).setUint32(0, 8 + mdatPayloadSize, false);
  mdatHeader.set(new TextEncoder().encode('mdat'), 4);

  const finalBuffer = new Uint8Array(ftyp.length + moovOutput.length + mdatHeader.length + mdatPayloadSize);
  finalBuffer.set(ftyp, 0);
  finalBuffer.set(moovOutput, ftyp.length);
  finalBuffer.set(mdatHeader, ftyp.length + moovOutput.length);

  let writePos = ftyp.length + moovOutput.length + 8;
  for (const s of allSamples) {
    finalBuffer.set(s.data, writePos);
    writePos += s.size;
  }

  onProgress(100, 'Standard MP4 Ready');
  return new Blob([finalBuffer], { type: 'video/mp4' });
}

/**
 * Universal Faststart MP4 Muxer for WebCodecs encoding (supports both video and AAC audio).
 */
export class SimpleMp4Muxer {
  constructor(options = {}) {
    this.width = options.width || 1920;
    this.height = options.height || 1080;
    // Dimensions must be even
    this.width = this.width - (this.width % 2);
    this.height = this.height - (this.height % 2);

    this.fps = options.fps || 30;
    this.videoTimeScale = 90000;
    this.audioSampleRate = options.audioSampleRate || 48000;
    this.audioChannels = options.audioChannels || 2;

    this.videoSamples = [];
    this.audioSamples = [];
    this.videoDescription = options.description || null; // avcC
    this.audioDescription = options.audioDescription || null; // AudioSpecificConfig
  }

  addVideoChunk(chunk, metadata) {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);

    if (metadata && metadata.decoderConfig && metadata.decoderConfig.description) {
      this.videoDescription = new Uint8Array(metadata.decoderConfig.description);
    }

    this.videoSamples.push({
      data,
      isKeyframe: chunk.type === 'key',
      timestamp: chunk.timestamp, // in microseconds
      duration: chunk.duration || Math.round(1000000 / this.fps)
    });
  }

  addAudioChunk(chunk, metadata) {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);

    if (metadata && metadata.decoderConfig && metadata.decoderConfig.description) {
      this.audioDescription = new Uint8Array(metadata.decoderConfig.description);
    }

    this.audioSamples.push({
      data,
      timestamp: chunk.timestamp,
      duration: chunk.duration || 1024
    });
  }

  finalize() {
    const tracks = {};

    // 1. Video track
    if (this.videoSamples.length > 0) {
      const avcC = this.videoDescription 
        ? makeBox('avcC', this.videoDescription)
        : makeBox('avcC', new Uint8Array([1, 0x64, 0, 0x1f, 0xff, 0xe1, 0, 0, 0]));

      const avc1 = makeBox('avc1',
        new Uint8Array(6),
        u16(1),
        u16(0),
        u16(0),
        new Uint8Array(12),
        u16(this.width),
        u16(this.height),
        u32(0x00480000), // 72 dpi
        u32(0x00480000),
        u32(0),
        u16(1),
        new Uint8Array(32), // compressor name
        u16(0x0018), // depth 24
        u16(0xffff),
        avcC
      );

      const stsd = makeBox('stsd', new Uint8Array(4), u32(1), avc1);

      tracks[1] = {
        trackId: 1,
        handlerType: 'vide',
        timescale: this.videoTimeScale,
        width: this.width,
        height: this.height,
        stsdBox: stsd,
        samples: this.videoSamples.map(s => ({
          data: s.data,
          duration: Math.max(1, Math.round((s.duration / 1000000) * this.videoTimeScale)),
          size: s.data.length,
          isKeyframe: s.isKeyframe
        }))
      };
    }

    // 2. Audio track (AAC)
    if (this.audioSamples.length > 0) {
      const asc = this.audioDescription || new Uint8Array([0x11, 0x90]); // 48kHz stereo AAC-LC
      const esds = this.createEsdsBox(asc);

      const mp4a = makeBox('mp4a',
        new Uint8Array(6),
        u16(1),
        new Uint8Array(8),
        u16(this.audioChannels),
        u16(16),
        u16(0),
        u16(0),
        u32(this.audioSampleRate << 16),
        esds
      );

      const stsd = makeBox('stsd', new Uint8Array(4), u32(1), mp4a);

      tracks[2] = {
        trackId: 2,
        handlerType: 'soun',
        timescale: this.audioSampleRate,
        width: 0,
        height: 0,
        stsdBox: stsd,
        samples: this.audioSamples.map(s => ({
          data: s.data,
          duration: s.duration || 1024,
          size: s.data.length,
          isKeyframe: true
        }))
      };
    }

    // Build standard MP4 structure
    const movieTimescale = 1000;
    let maxMovieDuration = 0;
    for (const t of Object.values(tracks)) {
      t.trackDuration = t.samples.reduce((sum, s) => sum + s.duration, 0);
      const durSec = t.trackDuration / t.timescale;
      t.movieDuration = Math.round(durSec * movieTimescale);
      if (t.movieDuration > maxMovieDuration) maxMovieDuration = t.movieDuration;
    }

    const allSamples = [];
    for (const t of Object.values(tracks)) {
      let curTime = 0;
      for (let i = 0; i < t.samples.length; i++) {
        const s = t.samples[i];
        allSamples.push({
          trackId: t.trackId,
          timeSec: curTime / t.timescale,
          size: s.size,
          data: s.data
        });
        curTime += s.duration;
      }
    }
    allSamples.sort((a, b) => a.timeSec - b.timeSec);

    let curMdatRelOffset = 8;
    const trackSampleOffsets = {};
    for (const t of Object.values(tracks)) trackSampleOffsets[t.trackId] = [];
    for (const s of allSamples) {
      trackSampleOffsets[s.trackId].push(curMdatRelOffset);
      curMdatRelOffset += s.size;
    }

    const ftyp = makeBox('ftyp',
      new TextEncoder().encode('isom'),
      u32(0x200),
      new TextEncoder().encode('isomiso2avc1mp41')
    );

    function makeMoov(baseOffset) {
      const mvhd = makeBox('mvhd',
        new Uint8Array(4),
        u32(0), u32(0),
        u32(movieTimescale),
        u32(maxMovieDuration),
        u32(0x00010000),
        u16(0x0100),
        new Uint8Array(10),
        u32(0x00010000), u32(0), u32(0),
        u32(0), u32(0x00010000), u32(0),
        u32(0), u32(0), u32(0x40000000),
        new Uint8Array(24),
        u32(Object.keys(tracks).length + 1)
      );

      const traks = [];
      for (const t of Object.values(tracks)) {
        const isVideo = t.handlerType === 'vide';
        const tkhd = makeBox('tkhd',
          new Uint8Array([0, 0, 0, 7]),
          u32(0), u32(0),
          u32(t.trackId),
          u32(0),
          u32(t.movieDuration),
          new Uint8Array(8),
          u16(0), u16(0),
          u16(isVideo ? 0 : 0x0100),
          u16(0),
          u32(0x00010000), u32(0), u32(0),
          u32(0), u32(0x00010000), u32(0),
          u32(0), u32(0), u32(0x40000000),
          u32(isVideo ? (t.width << 16) : 0),
          u32(isVideo ? (t.height << 16) : 0)
        );

        const mdhd = makeBox('mdhd',
          new Uint8Array(4),
          u32(0), u32(0),
          u32(t.timescale),
          u32(t.trackDuration),
          u16(0x55c4),
          u16(0)
        );

        const hdlr = makeBox('hdlr',
          new Uint8Array(4),
          u32(0),
          new TextEncoder().encode(t.handlerType),
          new Uint8Array(12),
          new TextEncoder().encode((isVideo ? 'VideoHandler' : 'SoundHandler') + '\0')
        );

        const mhd = isVideo 
          ? makeBox('vmhd', new Uint8Array([0, 0, 0, 1]), u16(0), new Uint8Array(6))
          : makeBox('smhd', new Uint8Array(4), u16(0), u16(0));

        const dinf = makeBox('dinf',
          makeBox('dref', new Uint8Array(4), u32(1), makeBox('url ', new Uint8Array([0, 0, 0, 1])))
        );

        // stts
        const sttsEntries = [];
        let curD = null, curC = 0;
        for (const s of t.samples) {
          if (curD === null) { curD = s.duration; curC = 1; }
          else if (s.duration === curD) { curC++; }
          else { sttsEntries.push(u32(curC), u32(curD)); curD = s.duration; curC = 1; }
        }
        if (curC > 0) sttsEntries.push(u32(curC), u32(curD));
        const stts = makeBox('stts', new Uint8Array(4), u32(sttsEntries.length / 2), ...sttsEntries);

        let stss = null;
        if (isVideo) {
          const keyIdx = [];
          for (let i = 0; i < t.samples.length; i++) {
            if (t.samples[i].isKeyframe) keyIdx.push(u32(i + 1));
          }
          if (keyIdx.length > 0) {
            stss = makeBox('stss', new Uint8Array(4), u32(keyIdx.length), ...keyIdx);
          }
        }

        const stszEntries = t.samples.map(s => u32(s.size));
        const stsz = makeBox('stsz', new Uint8Array(4), u32(0), u32(t.samples.length), ...stszEntries);
        const stsc = makeBox('stsc', new Uint8Array(4), u32(1), u32(1), u32(1), u32(1));
        const offsets = trackSampleOffsets[t.trackId].map(rel => u32(baseOffset + rel));
        const stco = makeBox('stco', new Uint8Array(4), u32(offsets.length), ...offsets);

        const stblParts = [t.stsdBox, stts];
        if (stss) stblParts.push(stss);
        stblParts.push(stsc, stsz, stco);

        const stbl = makeBox('stbl', ...stblParts);
        const minf = makeBox('minf', mhd, dinf, stbl);
        const mdia = makeBox('mdia', mdhd, hdlr, minf);
        traks.push(makeBox('trak', tkhd, mdia));
      }

      return makeBox('moov', mvhd, ...traks);
    }

    const dummyMoov = makeMoov(0);
    const mdatOffset = ftyp.length + dummyMoov.length;
    const moovOutput = makeMoov(mdatOffset);

    let mdatPayloadSize = 0;
    for (const s of allSamples) mdatPayloadSize += s.size;
    const mdatHeader = new Uint8Array(8);
    new DataView(mdatHeader.buffer).setUint32(0, 8 + mdatPayloadSize, false);
    mdatHeader.set(new TextEncoder().encode('mdat'), 4);

    const finalBuffer = new Uint8Array(ftyp.length + moovOutput.length + mdatHeader.length + mdatPayloadSize);
    finalBuffer.set(ftyp, 0);
    finalBuffer.set(moovOutput, ftyp.length);
    finalBuffer.set(mdatHeader, ftyp.length + moovOutput.length);

    let writePos = ftyp.length + moovOutput.length + 8;
    for (const s of allSamples) {
      finalBuffer.set(s.data, writePos);
      writePos += s.size;
    }

    return new Blob([finalBuffer], { type: 'video/mp4' });
  }

  createEsdsBox(audioSpecificConfig) {
    const asc = new Uint8Array(audioSpecificConfig);
    const decSpecificInfo = [0x05, asc.length, ...asc];
    const decConfigDescr = [
      0x04,
      13 + decSpecificInfo.length,
      0x40, // Audio ISO/IEC 14496-3 (AAC)
      0x15, // streamType Audio
      0x00, 0x00, 0x00,
      0x00, 0x01, 0xf4, 0x00,
      0x00, 0x01, 0xf4, 0x00,
      ...decSpecificInfo
    ];
    const slConfigDescr = [0x06, 0x01, 0x02];
    const esDescr = [
      0x03,
      3 + decConfigDescr.length + slConfigDescr.length,
      0x00, 0x01,
      0x00,
      ...decConfigDescr,
      ...slConfigDescr
    ];
    return makeBox('esds', new Uint8Array(4), new Uint8Array(esDescr));
  }
}

/**
 * Renders a Screen Studio style framed video with gradients, rounded corners and drop shadows.
 */
export function drawFramedVideo(ctx, video, canvasWidth, canvasHeight, frameStyle = {}) {
  const {
    background = 'midnight',
    padding = 32,
    radius = 16,
    shadow = true
  } = frameStyle;

  // 1. Draw Background Gradient
  const grad = ctx.createLinearGradient(0, 0, canvasWidth, canvasHeight);
  if (background === 'midnight') {
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.5, '#1e1b4b');
    grad.addColorStop(1, '#312e81');
  } else if (background === 'sunset') {
    grad.addColorStop(0, '#ffedd5');
    grad.addColorStop(0.5, '#fb7185');
    grad.addColorStop(1, '#701a75');
  } else if (background === 'cyberpunk') {
    grad.addColorStop(0, '#09090b');
    grad.addColorStop(0.5, '#164e63');
    grad.addColorStop(1, '#0e7490');
  } else if (background === 'emerald') {
    grad.addColorStop(0, '#022c22');
    grad.addColorStop(0.5, '#064e3b');
    grad.addColorStop(1, '#0f766e');
  } else if (background === 'slate') {
    grad.addColorStop(0, '#1e293b');
    grad.addColorStop(1, '#0f172a');
  } else {
    grad.addColorStop(0, '#111827');
    grad.addColorStop(1, '#1f2937');
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  // 2. Inner video bounds
  const pad = Math.max(0, padding);
  const innerW = Math.max(20, canvasWidth - (pad * 2));
  const innerH = Math.max(20, canvasHeight - (pad * 2));
  const innerX = pad;
  const innerY = pad;
  const rad = Math.min(radius, Math.min(innerW, innerH) / 2);

  // 3. Drop Shadow
  if (shadow) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = Math.max(16, pad);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(8, pad / 2);
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(innerX, innerY, innerW, innerH, rad);
    } else {
      ctx.rect(innerX, innerY, innerW, innerH);
    }
    ctx.fill();
    ctx.restore();
  }

  // 4. Clip rounded rectangle and render video
  ctx.save();
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(innerX, innerY, innerW, innerH, rad);
  } else {
    ctx.rect(innerX, innerY, innerW, innerH);
  }
  ctx.clip();
  ctx.drawImage(video, innerX, innerY, innerW, innerH);
  ctx.restore();
}

/**
 * Universal MP4 Exporter:
 * - If fMP4 (from Chrome's native MediaRecorder), remuxes instantly into standard WhatsApp-ready MP4.
 * - If WebM, transcodes to standard MP4 using WebCodecs with H.264 & AAC.
 * - Supports size compression (e.g. WhatsApp/Discord < 16MB) and Screen Studio canvas framing.
 */
export async function convertWebmToMp4(videoBlob, onProgress = () => {}, options = {}) {
  const hasFraming = options.frameStyle && options.frameStyle.enabled && options.frameStyle.background !== 'none';
  const isCompressed = options.compress === true || options.maxSizeMb !== undefined;

  // 1. Instant Remux for Fragmented MP4 recordings (when not re-framing or compressing)
  const isFmp4 = await isFragmentedMp4(videoBlob);
  if (isFmp4 && !hasFraming && !isCompressed) {
    onProgress(15, 'Preparing WhatsApp-optimized MP4...');
    const result = await remuxFmp4ToStandardMp4(videoBlob, options, onProgress);
    onProgress(100, 'MP4 Export Ready');
    return result;
  }

  // 2. If already standard MP4 without trim, framing, or compression, return directly
  const hasTrim = (options.startTime !== undefined && options.startTime > 0) || 
                  (options.endTime !== undefined && options.endTime > 0);
  if (videoBlob.type && videoBlob.type.includes('mp4') && !hasTrim && !hasFraming && !isCompressed) {
    onProgress(100, 'MP4 Export Ready');
    return videoBlob;
  }

  // 3. WebCodecs Transcoding
  return new Promise(async (resolve, reject) => {
    let videoUrl = null;
    let audioCtx = null;
    try {
      onProgress(5, 'Analyzing video track...');
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.crossOrigin = 'anonymous';

      videoUrl = URL.createObjectURL(videoBlob);
      video.src = videoUrl;

      await new Promise((res, rej) => {
        video.onloadedmetadata = () => res(true);
        video.onerror = () => rej(new Error('Failed to load video metadata'));
      });

      let rawW = video.videoWidth || 1920;
      let rawH = video.videoHeight || 1080;

      // Handle compression scaling (cap at 1280px for 720p HD compact files)
      let targetW = rawW;
      let targetH = rawH;
      if (isCompressed && targetW > 1280) {
        targetH = Math.round((1280 / targetW) * targetH);
        targetW = 1280;
      }
      const width = targetW - (targetW % 2);
      const height = targetH - (targetH % 2);

      let rawDuration = 1;
      if (video.duration && isFinite(video.duration) && video.duration > 0) {
        rawDuration = video.duration;
      } else if (options.duration && isFinite(options.duration) && options.duration > 0) {
        rawDuration = options.duration;
      }

      const startTime = Math.max(0, options.startTime ?? 0);
      const endTime = Math.min(rawDuration, (options.endTime && options.endTime > 0) ? options.endTime : rawDuration);
      const duration = Math.max(0.1, endTime - startTime);
      const fps = isCompressed ? 24 : (duration > 60 ? 15 : (duration > 20 ? 20 : 24));
      const maxFrames = Math.max(1, Math.round(duration * fps));
      const frameTime = duration / maxFrames;

      // Calculate bitrate
      const targetMb = options.maxSizeMb || 14.5; // 14.5 MB fits comfortably under WhatsApp's 16MB limit
      const targetBits = targetMb * 1024 * 1024 * 8;
      const targetBitrate = isCompressed 
        ? Math.max(350_000, Math.min(2_200_000, Math.floor((targetBits / duration) - 96_000)))
        : 4_500_000;

      onProgress(12, 'Selecting H.264 profile...');

      let selectedCodec = null;
      if (typeof VideoEncoder !== 'undefined') {
        const candidateCodecs = [
          'avc1.4d002a', // H.264 Main Profile Level 4.2
          'avc1.64002a', // H.264 High Profile Level 4.2
          'avc1.42002a', // H.264 Baseline Profile Level 4.2
          'avc1.640033', // H.264 High Profile Level 5.1
          'avc1.4d0033',
          'avc1.42001f'
        ];

        for (const candidate of candidateCodecs) {
          try {
            const support = await VideoEncoder.isConfigSupported({
              codec: candidate,
              width,
              height,
              bitrate: targetBitrate,
              framerate: fps,
              hardwareAcceleration: 'no-preference'
            });
            if (support && support.supported) {
              selectedCodec = candidate;
              break;
            }
          } catch {}
        }
      }

      if (!selectedCodec) {
        throw new Error('Your browser does not have a supported H.264 encoder.');
      }

      const muxer = new SimpleMp4Muxer({ width, height, fps });

      // Audio decoding & AAC encoding
      let aacEncoder = null;
      if (typeof AudioEncoder !== 'undefined') {
        try {
          const aacSupport = await AudioEncoder.isConfigSupported({
            codec: 'mp4a.40.2',
            numberOfChannels: 2,
            sampleRate: 48000,
            bitrate: isCompressed ? 96000 : 128000
          });

          if (aacSupport && aacSupport.supported) {
            audioCtx = new AudioContext({ sampleRate: 48000 });
            const arrayBuf = await videoBlob.arrayBuffer();
            const decodedAudio = await audioCtx.decodeAudioData(arrayBuf).catch(() => null);

            if (decodedAudio && decodedAudio.length > 0) {
              aacEncoder = new AudioEncoder({
                output: (chunk, metadata) => {
                  muxer.addAudioChunk(chunk, metadata);
                },
                error: (e) => console.warn('AudioEncoder warning:', e)
              });

              aacEncoder.configure({
                codec: 'mp4a.40.2',
                numberOfChannels: 2,
                sampleRate: 48000,
                bitrate: isCompressed ? 96000 : 128000
              });

              const channelDataL = decodedAudio.getChannelData(0);
              const channelDataR = decodedAudio.numberOfChannels > 1 ? decodedAudio.getChannelData(1) : channelDataL;
              const startSample = Math.floor(startTime * 48000);
              const endSample = Math.min(decodedAudio.length, Math.floor(endTime * 48000));
              const sliceLen = Math.max(0, endSample - startSample);

              if (sliceLen > 0) {
                const blockSize = 1024;
                for (let pos = 0; pos < sliceLen; pos += blockSize) {
                  const curBlock = Math.min(blockSize, sliceLen - pos);
                  const pcm = new Float32Array(curBlock * 2);
                  for (let s = 0; s < curBlock; s++) {
                    pcm[s * 2] = channelDataL[startSample + pos + s] || 0;
                    pcm[s * 2 + 1] = channelDataR[startSample + pos + s] || 0;
                  }
                  const audioData = new AudioData({
                    format: 'f32',
                    sampleRate: 48000,
                    numberOfFrames: curBlock,
                    numberOfChannels: 2,
                    timestamp: Math.round((pos / 48000) * 1_000_000),
                    data: pcm
                  });
                  aacEncoder.encode(audioData);
                  audioData.close();
                }
                await aacEncoder.flush().catch(() => {});
              }
            }
          }
        } catch (aErr) {
          console.warn('Audio transcoding notice:', aErr);
        }
      }

      const encoder = new VideoEncoder({
        output: (chunk, metadata) => {
          muxer.addVideoChunk(chunk, metadata);
        },
        error: (e) => console.warn('VideoEncoder notice:', e)
      });

      encoder.configure({
        codec: selectedCodec,
        width,
        height,
        bitrate: targetBitrate,
        framerate: fps,
        hardwareAcceleration: 'no-preference'
      });

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });

      for (let i = 0; i < maxFrames; i++) {
        if (encoder.state !== 'configured') break;

        while (encoder.encodeQueueSize > 4 && encoder.state === 'configured') {
          await new Promise(r => setTimeout(r, 8));
        }

        const seekTarget = startTime + (i * frameTime);
        video.currentTime = seekTarget;

        await new Promise(r => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            video.removeEventListener('seeked', finish);
            r(true);
          };
          video.addEventListener('seeked', finish);
          setTimeout(finish, 120);
        });

        let videoFrame = null;
        try {
          const timestampMicros = Math.round(i * frameTime * 1_000_000);
          if (hasFraming) {
            drawFramedVideo(ctx, video, width, height, options.frameStyle);
            videoFrame = new VideoFrame(canvas, {
              timestamp: timestampMicros,
              duration: Math.round(frameTime * 1_000_000)
            });
          } else {
            try {
              if (width !== rawW || height !== rawH) {
                ctx.drawImage(video, 0, 0, width, height);
                videoFrame = new VideoFrame(canvas, {
                  timestamp: timestampMicros,
                  duration: Math.round(frameTime * 1_000_000)
                });
              } else {
                videoFrame = new VideoFrame(video, {
                  timestamp: timestampMicros,
                  duration: Math.round(frameTime * 1_000_000)
                });
              }
            } catch {
              ctx.drawImage(video, 0, 0, width, height);
              videoFrame = new VideoFrame(canvas, {
                timestamp: timestampMicros,
                duration: Math.round(frameTime * 1_000_000)
              });
            }
          }

          const isKeyframe = (i % (fps * 2) === 0);
          if (encoder.state === 'configured') {
            encoder.encode(videoFrame, { keyFrame: isKeyframe });
          }
        } finally {
          if (videoFrame) videoFrame.close();
        }

        const pct = Math.min(92, Math.round(20 + (i / maxFrames) * 72));
        if (i % 4 === 0) {
          onProgress(pct, `Encoding MP4 frame ${i + 1} of ${maxFrames}...`);
        }
      }

      onProgress(95, 'Finalizing faststart MP4 container...');
      if (encoder.state === 'configured') {
        await encoder.flush().catch(() => {});
        encoder.close();
      }

      if (muxer.videoSamples.length > 0) {
        const mp4Blob = muxer.finalize();
        if (videoUrl) URL.revokeObjectURL(videoUrl);
        if (audioCtx) audioCtx.close().catch(() => {});
        onProgress(100, 'MP4 Export Ready');
        resolve(mp4Blob);
        return;
      }

      throw new Error('Video frames could not be extracted');

    } catch (err) {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      if (audioCtx) audioCtx.close().catch(() => {});
      reject(err);
    }
  });
}

/**
 * Exports video or trimmed segment to Animated GIF with optional canvas framing.
 */
export async function convertVideoToGif(videoBlob, onProgress = () => {}, options = {}) {
  return new Promise(async (resolve, reject) => {
    let videoUrl = null;
    try {
      onProgress(5, 'Preparing GIF engine...');
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.crossOrigin = 'anonymous';

      videoUrl = URL.createObjectURL(videoBlob);
      video.src = videoUrl;

      await new Promise((res, rej) => {
        video.onloadedmetadata = () => res(true);
        video.onerror = () => rej(new Error('Failed to load video for GIF export'));
      });

      let rawW = video.videoWidth || 1280;
      let rawH = video.videoHeight || 720;
      // High-quality, fast GIF max resolution: 640px wide
      const targetW = Math.min(640, rawW);
      const targetH = Math.round((targetW / rawW) * rawH);
      const width = targetW - (targetW % 2);
      const height = targetH - (targetH % 2);

      let rawDuration = 1;
      if (video.duration && isFinite(video.duration) && video.duration > 0) {
        rawDuration = video.duration;
      } else if (options.duration && isFinite(options.duration) && options.duration > 0) {
        rawDuration = options.duration;
      }

      const startTime = Math.max(0, options.startTime ?? 0);
      const endTime = Math.min(rawDuration, (options.endTime && options.endTime > 0) ? options.endTime : rawDuration);
      const duration = Math.max(0.1, endTime - startTime);

      // GIF standard framerate: 10-12 fps for smooth playback and compact size
      const fps = duration > 20 ? 8 : (duration > 8 ? 10 : 12);
      const maxFrames = Math.min(180, Math.max(1, Math.round(duration * fps)));
      const frameTime = duration / maxFrames;
      const delayMs = Math.round(1000 / fps);

      const hasFraming = options.frameStyle && options.frameStyle.enabled && options.frameStyle.background !== 'none';
      const encoder = new FastGifEncoder(width, height, delayMs);

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });

      for (let i = 0; i < maxFrames; i++) {
        const seekTarget = startTime + (i * frameTime);
        video.currentTime = seekTarget;

        await new Promise(r => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            video.removeEventListener('seeked', finish);
            r(true);
          };
          video.addEventListener('seeked', finish);
          setTimeout(finish, 120);
        });

        if (hasFraming) {
          drawFramedVideo(ctx, video, width, height, options.frameStyle);
        } else {
          ctx.drawImage(video, 0, 0, width, height);
        }

        const imgData = ctx.getImageData(0, 0, width, height);
        encoder.addFrame(imgData.data);

        const pct = Math.min(94, Math.round(10 + (i / maxFrames) * 82));
        if (i % 3 === 0) {
          onProgress(pct, `Rendering GIF frame ${i + 1} of ${maxFrames}...`);
        }
      }

      onProgress(96, 'Building GIF file...');
      const gifBlob = encoder.finalize();
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      onProgress(100, 'GIF Export Ready');
      resolve(gifBlob);

    } catch (err) {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      reject(err);
    }
  });
}
