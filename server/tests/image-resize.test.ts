import assert from "assert";
import test from "node:test";
import Jimp from "jimp";
import { SHARE_SHOT_DPR, SHARE_PHOTO_WIDTH, thumbForShare } from "../src/image-resize";

test("share thumbnails use the template widths and screenshot DPR", async () => {
  const source = await new Jimp(900, 450, 0xffffffff).getBufferAsync(Jimp.MIME_JPEG);
  assert.equal(SHARE_SHOT_DPR, 1.5);
  for (const [width, pixels] of [[SHARE_PHOTO_WIDTH.hero, 686], [SHARE_PHOTO_WIDTH.strip, 320]]) {
    const uri = await thumbForShare(source, width);
    assert.match(uri, /^data:image\/jpeg;base64,/);
    const image = await Jimp.read(Buffer.from(uri.split(",")[1], "base64"));
    assert.equal(image.getWidth(), pixels);
    assert.equal(image.getHeight(), pixels / 2);
  }
});
