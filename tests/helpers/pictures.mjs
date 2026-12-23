// Small valid pictures for tests, without any real photograph.
export const GPS = 'GPS-37.97-23.72';
const seg = (m, data) => Buffer.concat([Buffer.from([0xff, m, (data.length + 2) >> 8, (data.length + 2) & 255]), data]);
// A structurally valid JPEG of 16x8 grey points; `seed` changes its bytes, `pad` its length.
export function sampleJpeg({gps = false, seed = 0, pad = 0, width = 16, height = 8} = {}) {
  const scan = Buffer.from(Array.from({length: 40 + pad}, (_, i) => (i * 7 + seed * 13 + (i >> 8) * 3 + (seed >> 4)) % 254));
  return new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    ...(gps ? [seg(0xe1, Buffer.from('Exif\0\0' + GPS, 'latin1')), seg(0xfe, Buffer.from('a comment'))] : []),
    seg(0xdb, Buffer.alloc(65, 16).fill(0, 0, 1)), seg(0xc0, Buffer.from([8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0])),
    seg(0xc4, Buffer.concat([Buffer.from([0]), Buffer.from([1, ...Array(15).fill(0)]), Buffer.from([0])])),
    seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), scan, Buffer.from([0xff, 0xd9])]));
}
