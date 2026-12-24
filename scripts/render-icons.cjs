// Run from the project root with node scripts/render-icons.cjs.
const sharp = require('sharp')
const assert = require('node:assert/strict')

async function render(size, maskable = false) {
  const mark = sharp('scripts/budge-bold.svg', { density: 288 })
  // Keep the whole monogram inside Android's central 80% safe circle.
  const inset = maskable ? 12 : 0
  const png = await mark.resize(size - 2 * inset)
    .extend({ top: inset, bottom: inset, left: inset, right: inset, background: '#00453F' })
    .removeAlpha().png().toBuffer()
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
  assert.equal(info.width, size)
  assert.equal(info.height, size)
  assert.equal(info.channels, 3)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (Math.hypot(x + 0.5 - size/2, y + 0.5 - size/2) > size * 0.4) {
        assert.equal(data.readUIntBE((y * size + x) * 3, 3), 0x00453f)
      }
    }
  }
  require('node:fs').writeFileSync('public/icons/budge-bold-' + (maskable ? 'maskable' : size) + '.png', png)
}
Promise.all([render(180), render(192), render(512), render(512, true)]).catch(error => {
  console.error(error)
  process.exitCode = 1
})
