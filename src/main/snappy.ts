import snappyjs from 'snappyjs'

// Kafka brokers use the xerial Snappy framing (as produced by Java's
// SnappyOutputStream), not raw Snappy blocks. Raw blocks produced by snappyjs
// are not readable by brokers and vice versa, so we frame/unframe manually.

const SNAPPY_MAGIC = Buffer.from([0x82, 0x53, 0x4e, 0x41, 0x50, 0x50, 0x59, 0x00])
const SNAPPY_HEADER_LENGTH = 16
const SNAPPY_BLOCK_SIZE = 32 * 1024
// Guard against pathological or malicious input expanding beyond a sane size.
const MAX_DECOMPRESSED_SIZE = 256 * 1024 * 1024
const MAX_COMPRESSED_BLOCK_SIZE = 64 * 1024 * 1024

function buildHeader(): Buffer {
  const header = Buffer.alloc(SNAPPY_HEADER_LENGTH)
  SNAPPY_MAGIC.copy(header, 0)
  header.writeUInt32BE(1, 8) // stream version
  header.writeUInt32BE(1, 12) // compatible version
  return header
}

function hasXerialHeader(buffer: Buffer): boolean {
  return (
    buffer.length >= SNAPPY_HEADER_LENGTH &&
    buffer.subarray(0, SNAPPY_MAGIC.length).equals(SNAPPY_MAGIC)
  )
}

/**
 * Compress a payload using the xerial Snappy framing expected by Kafka brokers.
 */
export function compressSnappy(input: Buffer): Buffer {
  const chunks: Buffer[] = [buildHeader()]
  for (let offset = 0; offset < input.length; offset += SNAPPY_BLOCK_SIZE) {
    const block = input.subarray(offset, offset + SNAPPY_BLOCK_SIZE)
    const compressed = Buffer.from(snappyjs.compress(block))
    const lengthPrefix = Buffer.alloc(4)
    lengthPrefix.writeUInt32BE(compressed.length, 0)
    chunks.push(lengthPrefix, compressed)
  }
  return Buffer.concat(chunks)
}

/**
 * Decompress a Kafka Snappy payload. Accepts the xerial framing used by Kafka
 * and falls back to raw Snappy for payloads produced without framing.
 */
export function decompressSnappy(input: Buffer): Buffer {
  if (!hasXerialHeader(input)) {
    return Buffer.from(snappyjs.uncompress(input, MAX_DECOMPRESSED_SIZE))
  }

  const chunks: Buffer[] = []
  let total = 0
  let offset = SNAPPY_HEADER_LENGTH

  while (offset < input.length) {
    if (offset + 4 > input.length) {
      throw new Error('Invalid Snappy stream: truncated block length')
    }
    const blockLength = input.readUInt32BE(offset)
    offset += 4
    if (blockLength === 0) continue
    if (blockLength > MAX_COMPRESSED_BLOCK_SIZE) {
      throw new Error(`Invalid Snappy stream: block length ${blockLength} exceeds limit`)
    }
    if (offset + blockLength > input.length) {
      throw new Error('Invalid Snappy stream: truncated block')
    }
    const block = input.subarray(offset, offset + blockLength)
    offset += blockLength

    const remaining = MAX_DECOMPRESSED_SIZE - total
    const decompressed = Buffer.from(snappyjs.uncompress(block, remaining))
    total += decompressed.length
    if (total > MAX_DECOMPRESSED_SIZE) {
      throw new Error('Snappy stream expands beyond the maximum allowed size')
    }
    chunks.push(decompressed)
  }

  return Buffer.concat(chunks)
}
