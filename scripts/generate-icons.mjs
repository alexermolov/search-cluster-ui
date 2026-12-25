// Regenerates the application icon assets from build/icon.svg:
//   build/icon.png            512x512 icon (electron-builder fallback, macOS/Linux)
//   build/icon.ico            multi-size Windows icon (npm run dist:win)
//   src/renderer/public/icon.png  window + favicon icon bundled with the renderer
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { Resvg } from '@resvg/resvg-js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const svg = readFileSync(path.join(root, 'build', 'icon.svg'), 'utf8')

function renderPng(size) {
  const rendered = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render()
  return Buffer.from(rendered.asPng())
}

// Each entry stores the PNG payload directly; Windows Vista+ (and electron-builder)
// accept PNG-compressed icon entries for every supported size.
function packIco(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(images.length, 4)

  let offset = 6 + images.length * 16
  const entries = images.map(({ size, png }) => {
    const entry = Buffer.alloc(16)
    entry.writeUInt8(size >= 256 ? 0 : size, 0) // width, 0 means 256
    entry.writeUInt8(size >= 256 ? 0 : size, 1) // height, 0 means 256
    entry.writeUInt8(0, 2) // palette colours
    entry.writeUInt8(0, 3) // reserved
    entry.writeUInt16LE(1, 4) // colour planes
    entry.writeUInt16LE(32, 6) // bits per pixel
    entry.writeUInt32LE(png.length, 8)
    entry.writeUInt32LE(offset, 12)
    offset += png.length
    return entry
  })

  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)])
}

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]

const icon512 = renderPng(512)
writeFileSync(path.join(root, 'build', 'icon.png'), icon512)
writeFileSync(path.join(root, 'src', 'renderer', 'public', 'icon.png'), icon512)

const icoImages = ICO_SIZES.map((size) => ({ size, png: renderPng(size) }))
writeFileSync(path.join(root, 'build', 'icon.ico'), packIco(icoImages))

console.log(
  `Icons generated: build/icon.png (512), build/icon.ico (${ICO_SIZES.join(',')}), src/renderer/public/icon.png`,
)
